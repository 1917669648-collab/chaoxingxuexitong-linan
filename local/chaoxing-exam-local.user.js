// ==UserScript==
// @name         超星学习通-授权练习 AI 答题助手（本地版）
// @version      1.0.0.7
// @description  用于明确允许 AI 与自动化的练习。
// @author       CodingAQ
// @match        https://mooc1.chaoxing.com/exam-ans/mooc2/exam/preview*
// @match        https://mooc1.chaoxing.com/exam-ans/mooc2/exam/*
// @match        https://mooc1.chaoxing.com/mooc-ans/mooc2/work/dowork*
// @match        https://mooc1.chaoxing.com/mooc2/work/dowork*
// @grant        unsafeWindow
// @grant        GM_setValue
// @grant        GM_info
// @grant        GM_getValue
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @connect      p.cldisk.com
// @connect      *
// @match        http://127.0.0.1/exam-ans/mooc2/exam/local-practice
// @downloadURL  none
// @run-at       document-end
// ==/UserScript==

(function () {
    "use strict";

    if (location.hostname === "127.0.0.1" && location.port !== "18765") return;

    const workPage = /^(?:\/mooc-ans)?\/mooc2\/work\/dowork$/.test(location.pathname);
    if (location.pathname.includes("/work/dowork") && !workPage) return;

    const BLUE = "#559CE3";
    const DARK_BG = "#2b2b2b";
    const DARK_BG2 = "#3a3a3a";
    const LIGHT_TEXT = "#ddd";
    const BORDER_COLOR = "#444";

    function loadSettings() {
        return {
            baseUrl: GM_getValue("cx_baseUrl", "https://api.deepseek.com"),
            apiKey: GM_getValue("cx_apiKey", ""),
            model: GM_getValue("cx_model", "deepseek-flash"),
            preDelayMin: GM_getValue("cx_preDelayMin", 2),
            preDelayMax: GM_getValue("cx_preDelayMax", 4),
            postDelayMin: GM_getValue("cx_postDelayMin", 1),
            postDelayMax: GM_getValue("cx_postDelayMax", 2),
        };
    }

    function saveSettings(s) {
        GM_setValue("cx_baseUrl", s.baseUrl);
        GM_setValue("cx_apiKey", s.apiKey);
        GM_setValue("cx_model", s.model);
        GM_setValue("cx_preDelayMin", s.preDelayMin);
        GM_setValue("cx_preDelayMax", s.preDelayMax);
        GM_setValue("cx_postDelayMin", s.postDelayMin);
        GM_setValue("cx_postDelayMax", s.postDelayMax);
    }

    let settings = loadSettings();
    let questions = [];
    let currentIndex = 0;
    let answerCache = {};

    // ========== HELPERS ==========
    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function randomBetween(min, max) { return Math.random() * (max - min) + min; }

    function parseAiJson(text) {
        if (typeof text !== "string") return null;
        var cleaned = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
        try { return JSON.parse(cleaned); } catch (e) { return null; }
    }

    function askAIForJson(questionText) {
        return new Promise(function (resolve, reject) {
            var apiUrl = (settings.baseUrl.replace(/\/+$/, "")) + "/chat/completions";
            GM_xmlhttpRequest({
                method: "POST",
                anonymous: true,
                url: apiUrl,
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + settings.apiKey,
                },
                data: JSON.stringify({
                    model: settings.model,
                    ...(apiUrl === "https://api.deepseek.com/chat/completions"
                        ? { thinking: { type: "disabled" } } : {}),
                    messages: [
                        { role: "system", content: "你是一个考试答题助手。请根据题目内容直接给出正确答案。\n\n必须严格按照以下JSON格式返回，不要包含任何其他内容：\n单选题：{\"answer\":\"A\"}\n多选题：{\"answer\":[\"A\",\"C\"]}\n判断题：{\"answer\":\"正确\"} 或 {\"answer\":\"错误\"}\n\n简答题：{\"answer\":\"简洁答案和必要步骤\"}。填空题：{\"answer\":[\"第一空\",\"第二空\"]}，顺序和空数必须一致。若附有题图，先读取题图。简答和填空使用可直接输入的纯文本与 Unicode 数学符号（如 −、→、²、√、π、≤），复杂分式用括号和 / 表示，保留必要换行。只返回JSON，不要有 markdown 标记或额外文本。" },
                        { role: "user", content: questionText }
                    ],
                    temperature: 0.2,
                    max_tokens: workPage ? 1200 : 500,
                    ...(apiUrl === "https://api.deepseek.com/chat/completions"
                        ? { response_format: { type: "json_object" } } : {}),
                }),
                timeout: 30000,
                onload: function (resp) {
                    if (resp.status < 200 || resp.status >= 300) {
                        reject(new Error("API HTTP " + resp.status));
                        return;
                    }
                    try {
                        var data = JSON.parse(resp.responseText);
                        if (!data.choices || !data.choices[0] || !data.choices[0].message) {
                            reject(new Error("API返回格式异常")); return;
                        }
                        var content = data.choices[0].message.content;
                        var parsed = parseAiJson(content);
                        if (!parsed || !Object.prototype.hasOwnProperty.call(parsed, "answer")) {
                            reject(new Error("AI 未返回可用的答案 JSON"));
                            return;
                        }
                        parsed.raw = content;
                        resolve(parsed);
                    } catch (e) {
                        reject(new Error("解析响应失败: " + e.message));
                    }
                },
                onerror: function () { reject(new Error("网络请求失败")); },
                ontimeout: function () { reject(new Error("请求超时")); },
            });
        });
    }

    function optionKey(label, judgement) {
        var text = label.trim();
        var letter = text.match(/^([A-Z])(?:[.、．:：\s]|$)/i);
        if (!judgement) return letter ? letter[1].toUpperCase() : null;
        var words = (letter ? text.slice(letter[0].length) : text).trim();
        if (/^(正确|对|是|true|t|√)$/i.test(words)) return "true";
        if (/^(错误|错|否|false|f|×)$/i.test(words)) return "false";
        return letter ? letter[1].toUpperCase() : null;
    }

    function clickOption(questionEl, answer, type) {
        if (!questionEl) return false;

        var values = Array.isArray(answer) ? answer : [answer];
        var keys = values.map(function (value) {
            if (typeof value !== "string") return null;
            var text = value.trim();
            if (/^[A-Z]$/i.test(text) && Array.isArray(answer)) return text.toUpperCase();
            if (/^(正确|对|是|true|t|√)$/i.test(text)) return "true";
            if (/^(错误|错|否|false|f|×)$/i.test(text)) return "false";
            return /^[A-Z]$/i.test(text) ? text.toUpperCase() : null;
        });
        if (!keys.length || keys.includes(null) || new Set(keys).size !== keys.length) return false;

        var options = Array.from(questionEl.querySelectorAll(workPage ? ".answerBg" : ".answerBg, .before-after"))
            .filter(function (el, _index, all) {
                return !all.some(function (other) { return other !== el && other.contains(el); });
            });
        if (!options.length) {
            options = Array.from(questionEl.querySelectorAll("input[type='radio'], input[type='checkbox']"));
        }

        var judgement = type === "判断" || keys.includes("true") || keys.includes("false");
        var entries = options.map(function (el) {
            var input = el.matches("input") ? el : el.querySelector("input[type='radio'], input[type='checkbox']");
            var label = el.matches("input") ? (el.labels?.[0] || el.parentElement) : el;
            var kind = input?.type || el.getAttribute("role") ||
                (el.matches(".before-after") ? "checkbox" : "");
            var key = optionKey(label.textContent, judgement);
            if (workPage) {
                var marker = el.querySelector(".num_option[data], .num_option_dx[data]")?.getAttribute("data");
                if (judgement) key = optionKey((el.querySelector(".answer_p") || label).textContent, true);
                else if (/^[A-Z]$/i.test(marker || "")) key = marker.toUpperCase();
            }
            return { el: el, input: input, key: key, kind: kind };
        });

        var targets = keys.map(function (key) {
            var matches = entries.filter(function (entry) { return entry.key === key; });
            return matches.length === 1 ? matches[0] : null;
        });
        var exclusive = judgement || type === "单选" || questionEl.textContent.includes("单选题") ||
            questionEl.textContent.includes("判断题") ||
            entries.some(function (entry) { return entry.kind === "radio"; });
        if (judgement && type !== "判断" && !questionEl.textContent.includes("判断题") &&
            !(entries.length === 2 && entries.some(function (entry) { return entry.key === "true"; }) &&
            entries.some(function (entry) { return entry.key === "false"; }))) return false;
        if (targets.includes(null) || (exclusive && targets.length !== 1)) return false;
        if (targets.some(function (entry) { return entry.input?.disabled; })) return false;

        function selected(entry) {
            if (entry.input) return entry.input.checked;
            var aria = entry.el.getAttribute("aria-checked");
            if (aria !== null) return aria === "true";
            return entry.el.matches(".check_answer, .check_answer_dx") ||
                !!entry.el.querySelector(".check_answer, .check_answer_dx");
        }

        entries.forEach(function (entry) {
            if (!exclusive && selected(entry) && !targets.includes(entry)) entry.el.click();
        });
        targets.forEach(function (entry) {
            if (!selected(entry)) entry.el.click();
        });
        return entries.every(function (entry) {
            return selected(entry) === targets.includes(entry);
        });
    }

    function workFields(question) {
        return Array.from(question.querySelectorAll("textarea, input[type='text'], [contenteditable='true']"))
            .filter(function (field) {
                if (field.disabled || field.readOnly || field.closest("h3, .answerBg")) return false;
                return field.offsetParent !== null || field.matches("textarea[name]") &&
                    !!field.closest(".textDIV, .eidtDiv");
            });
    }

    function extractWorkQuestions() {
        return Array.from(document.querySelectorAll(".questionLi")).flatMap(function (element) {
            var title = element.querySelector("h3");
            if (!title || element.querySelector(".questionLi")) return [];
            var label = title.querySelector(".colorShallow")?.textContent || title.textContent.slice(0, 32);
            var type = label.match(/单选|多选|判断|填空|简答|问答/)?.[0] || "";
            var objective = ["单选", "多选", "判断"].includes(type);
            var fields = ["填空", "简答", "问答"].includes(type) ? workFields(element) : [];
            var nodes = [title].concat(Array.from(element.querySelectorAll(".answerBg")));
            var images = [];
            var text = nodes.map(function (node) {
                var clone = node.cloneNode(true);
                var originalImages = node.querySelectorAll("img");
                clone.querySelectorAll("img").forEach(function (image, index) {
                    if (originalImages[index].closest(".num_option, .num_option_dx")) {
                        image.remove();
                        return;
                    }
                    var formula = (image.getAttribute("data-latex") || image.getAttribute("data-tex") || "").trim();
                    if (formula) {
                        image.replaceWith(" " + formula + " ");
                        return;
                    }
                    images.push(originalImages[index]);
                    image.replaceWith(" [图 " + images.length + "] ");
                });
                clone.querySelectorAll("script, style, input, textarea").forEach(function (child) { child.remove(); });
                var text = clone.textContent.trim().replace(/\s+/g, " ");
                var marker = node.querySelector(".num_option[data], .num_option_dx[data]")?.getAttribute("data");
                return /^[A-Z]$/i.test(marker || "") && optionKey(text, false) !== marker.toUpperCase()
                    ? marker + ". " + text : text;
            }).join("\n");
            if (type === "填空") text += "\n填写空数：" + fields.length;
            return [{ element: element, type: type, objective: objective, fieldCount: fields.length, text: text, images: images }];
        });
    }

    const manualQuestionImages = new WeakMap();

    async function questionContent(question) {
        if (!question.images?.length) return question.text;
        if (!/^https:\/\/api\.deepseek\.com\/?$/.test(settings.baseUrl) || settings.model !== "deepseek-flash") {
            throw new Error("含图片的题目需要 DeepSeek 官方 deepseek-flash");
        }
        var manualImage = manualQuestionImages.get(question.element);
        if (manualImage) {
            return [
                { type: "text", text: question.text + "\n附图是当前题截图，含题干和选项中的题图，请按页面位置对应。" },
                { type: "image_url", image_url: { url: manualImage } },
            ];
        }
        if (question.images.length > 12) throw new Error("题图过多，可用「导入题图」提供整题截图");
        var parts = [{ type: "text", text: question.text }];
        for (var [index, image] of question.images.entries()) {
            var data;
            try {
                data = await imageData(image);
            } catch (error) {
                throw new Error("图 " + (index + 1) + "：" + error.message + "。可用「导入题图」提供整题截图");
            }
            parts.push({ type: "text", text: "图 " + (index + 1) }, { type: "image_url", image_url: { url: data } });
        }
        return parts;
    }

    async function imageData(image) {
        var src = image.currentSrc || image.getAttribute("src");
        if (!src) throw new Error("题图未加载");
        var url = new URL(src, location.href);
        var supported = /^data:image\/(?:png|jpeg|gif|webp);base64,/i;
        if (supported.test(url.href) && url.href.length < 3_000_000) return url.href;
        if (image.complete && image.naturalWidth && image.naturalWidth * image.naturalHeight <= 4_000_000) {
            try {
                var canvas = document.createElement("canvas");
                canvas.width = image.naturalWidth;
                canvas.height = image.naturalHeight;
                canvas.getContext("2d").drawImage(image, 0, 0);
                var data = canvas.toDataURL("image/png");
                if (supported.test(data) && data.length < 3_000_000) return data;
            } catch (error) { /* A CDN image can prevent canvas readback. */ }
        }
        var imageHost = /(^|\.)chaoxing\.com$/i.test(url.hostname) || url.hostname === "p.cldisk.com";
        if (url.protocol !== "https:" || url.username || url.password || !imageHost) {
            throw new Error("题图无法读取，请手动处理");
        }
        var bytes = await downloadImage(url);
        var type = imageMediaType(bytes);
        if (!type) throw new Error("题图响应不是支持的图片格式");
        return imageDataUrl(bytes, type);
    }

    function imageDataUrl(bytes, type) {
        return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(reader.result); };
            reader.onerror = function () { reject(new Error("题图编码失败")); };
            reader.readAsDataURL(new Blob([bytes], { type: type }));
        });
    }


    function canonicalImageUrl(url) {
        if (!["p.cldisk.com", "p.ananas.chaoxing.com"].includes(url.hostname) || url.search ||
            url.port || url.protocol !== "https:" || url.username || url.password) return url;
        var alias = url.pathname.match(/^\/star3\/origin\/([a-f0-9]{32})\.(png|jpe?g|gif|webp)$/i);
        if (alias) return new URL("/star4/" + alias[1] + "/origin." + alias[2], "https://p.cldisk.com");
        if (/^\/star[0-9]+\/[a-f0-9]{32}\/origin\.(?:png|jpe?g|gif|webp)$/i.test(url.pathname)) {
            return new URL(url.pathname, "https://p.cldisk.com");
        }
        return url;
    }

    async function downloadImage(url) {
        var source = location.origin + "/";
        url = canonicalImageUrl(url);
        var pageError;
        var localError;
        if (url.hostname === "p.cldisk.com" && !url.search &&
            /^\/star[0-9]+\/[a-f0-9]{32}\/origin\.(?:png|jpe?g|gif|webp)$/i.test(url.pathname)) {
            try {
                return await localImageRequest(url.pathname);
            } catch (error) {
                localError = error.message;
            }
        }
        if (url.hostname === "p.cldisk.com") {
            try {
                var response = await fetch(url.href, {
                    credentials: "omit",
                    referrer: source,
                    referrerPolicy: "strict-origin",
                    redirect: "error",
                    signal: AbortSignal.timeout(8000),
                });
                if (!response.ok) throw new Error("HTTP " + response.status);
                if (Number(response.headers.get("content-length")) > 2_000_000) {
                    throw new Error("图片超过 2 MB");
                }
                return checkedImageBytes(await response.arrayBuffer());
            } catch (error) {
                pageError = error.name === "TimeoutError" ? "超时" :
                    error instanceof TypeError ? "网络或跨域失败" : error.message;
            }
        }

        return new Promise(function (resolve, reject) {
            var timer;
            function finish(error, bytes) {
                clearTimeout(timer);
                if (error) reject(new Error("题图下载失败（" + url.hostname + "）：" +
                    (localError ? "本地取图 " + localError + "；" : "") +
                    (pageError ? "页面请求 " + pageError + "；" : "") + "扩展请求 " + error));
                else resolve(bytes);
            }
            var request = GM_xmlhttpRequest({
                method: "GET", url: url.href, anonymous: true, redirect: "error", responseType: "arraybuffer",
                headers: url.hostname === "p.cldisk.com" ? { Referer: source } : {},
                onprogress: function (event) {
                    if (event.loaded > 2_000_000) { finish("图片超过 2 MB"); request?.abort(); }
                },
                onload: function (response) {
                    if (response.status !== 200) { finish("HTTP " + response.status); return; }
                    try { finish(null, checkedImageBytes(response.response)); }
                    catch (error) { finish(error.message); }
                },
                onerror: function (response) {
                    finish(response?.status ? "HTTP " + response.status : "网络、TLS 或重定向失败");
                },
                onabort: function () { finish("已取消"); },
                ontimeout: function () { finish("超时"); },
            });
            timer = setTimeout(function () { finish("超时"); request?.abort(); }, 10000);
        });
    }

    function localImageRequest(pathname) {
        return new Promise(function (resolve, reject) {
            var timer;
            function finish(error, bytes) {
                clearTimeout(timer);
                if (error) reject(new Error(error));
                else resolve(bytes);
            }
            var request = GM_xmlhttpRequest({
                method: "GET",
                url: "http://127.0.0.1:18766/question-image" + pathname,
                headers: { "X-Chaoxing-Image": "1" },
                anonymous: true,
                redirect: "error",
                responseType: "arraybuffer",
                onload: function (response) {
                    if (response.status !== 200) { finish("HTTP " + response.status); return; }
                    try { finish(null, checkedImageBytes(response.response)); }
                    catch (error) { finish(error.message); }
                },
                onerror: function () { finish("无法连接"); },
                onabort: function () { finish("已取消"); },
                ontimeout: function () { finish("超时"); },
            });
            timer = setTimeout(function () { finish("超时"); request?.abort(); }, 9500);
        });
    }

    function checkedImageBytes(bytes) {
        if (!bytes?.byteLength) throw new Error("响应为空");
        if (bytes.byteLength > 2_000_000) throw new Error("图片超过 2 MB");
        return bytes;
    }

    function imageMediaType(buffer) {
        var bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 12));
        var header = Array.from(bytes.slice(0, 8)).join(",");
        if (header === "137,80,78,71,13,10,26,10") return "image/png";
        if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
        var signature = String.fromCharCode(...bytes);
        if (/^GIF8[79]a/.test(signature)) return "image/gif";
        if (/^RIFF....WEBP/s.test(signature)) return "image/webp";
        return null;
    }

    function fillWorkText(question, answer) {
        var fields = workFields(question.element);
        var values = question.type === "填空" ? answer : [answer];
        if (!Array.isArray(values) || !fields.length || values.length !== fields.length ||
            values.some(function (value) { return typeof value !== "string" || !value.trim() || value.length > 9000; })) return false;
        var writers = fields.map(function (field) {
            if (field.offsetParent === null && field.matches("textarea[name]")) {
                var page = typeof unsafeWindow === "undefined" ? window : unsafeWindow;
                var editors = Object.values(page.UE?.instants || {});
                var editor = editors.find(function (instance) {
                    return [field.name, field.id].filter(Boolean).includes(instance.key) ||
                        !!field.id && instance.container?.id === field.id;
                });
                if (!editor) {
                    var wrapper = field.closest(".textDIV, .eidtDiv");
                    var mounted = editors.filter(function (instance) {
                        return !!wrapper && !!instance.container && wrapper.contains(instance.container);
                    });
                    if (mounted.length === 1) editor = mounted[0];
                }
                if (!editor?.isReady || typeof editor.sync !== "function") return null;
                return function (value) {
                    var safe = document.createElement("div");
                    safe.textContent = value;
                    editor.setContent(safe.innerHTML.replace(/\n/g, "<br>"));
                    editor.sync();
                    field.dispatchEvent(new Event("input", { bubbles: true }));
                    field.dispatchEvent(new Event("change", { bubbles: true }));
                    return editor.getContentTxt().replace(/\s+/g, " ").trim() === value.replace(/\s+/g, " ");
                };
            }
            return function (value) {
                if (field.isContentEditable) field.textContent = value;
                else field.value = value;
                field.dispatchEvent(new Event("input", { bubbles: true }));
                field.dispatchEvent(new Event("change", { bubbles: true }));
                return (field.isContentEditable ? field.textContent : field.value) === value;
            };
        });
        if (writers.includes(null)) return false;
        return writers.map(function (write, index) { return write(values[index].trim()); }).every(Boolean);
    }

    function extractQuestions() {
        if (workPage) return extractWorkQuestions();
        // Only match div.questionLi (actual question items), NOT div.TiMu (wrapper)
        const items = document.querySelectorAll("div.questionLi");
        const result = [];
        items.forEach(function (q) {
            if (q.querySelector("div.questionLi") || q.querySelector(".TiMu")) return;
            var clone = q.cloneNode(true);
            clone.querySelectorAll("script, style").forEach(function (s) { s.remove(); });
            let text = clone.textContent.trim().replace(/[\s]+/g, " ").trim();
            text = text.replace(/var\s+wordNum[^;]*;/g, "").trim();
            text = text.replace(/window\.UEDITOR_CONFIG[^;]*;/g, "").trim();
            if (text.length > 0) result.push({ element: q, text: text });
        });
        if (result.length === 0) {
            const altItems = document.querySelectorAll(".TiMu:not(.TiMu .TiMu)");
            altItems.forEach(function (q) {
                if (q.querySelector("div.questionLi") || q.querySelector(".TiMu")) return;
                var clone = q.cloneNode(true);
                clone.querySelectorAll("script, style").forEach(function (s) { s.remove(); });
                let text = clone.textContent.trim().replace(/[\s]+/g, " ").trim();
                if (text.length > 0) result.push({ element: q, text: text });
            });
        }
        return result;
    }

    function formatQuestions() {
        return questions.map(function (q, i) {
            return "【第" + (i + 1) + "题】\n" + q.text;
        }).join("\n\n");
    }

    let toastTimer = null;
    function showToast(msg, duration) {
        if (!duration) duration = 2000;
        var toast = document.getElementById("cx-toast");
        if (!toast) {
            toast = document.createElement("div");
            toast.id = "cx-toast";
            toast.style.cssText = "\
                position: fixed; bottom: 40px; left: 50%; transform: translateX(-50%);\
                background: " + BLUE + "; color: #fff; padding: 8px 18px; border-radius: 4px;\
                font-size: 13px; z-index: 2147483647; pointer-events: none;\
                opacity: 0; transition: opacity 0.3s ease;\
                font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;\
            ";
            document.body.appendChild(toast);
        }
        toast.textContent = msg;
        toast.style.opacity = "1";
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { toast.style.opacity = "0"; }, duration);
    }

    function copyToClipboard(text) {
        navigator.clipboard.writeText(text).then(function () {
            showToast("已复制到剪贴板");
        })["catch"](function () {
            var ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.left = "-9999px";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
            showToast("已复制到剪贴板");
        });
    }

    function createToggle(label, key, onChange) {
        var wrapper = document.createElement("div");
        wrapper.style.cssText = "\
            display: flex; align-items: center; justify-content: space-between;\
            padding: 6px 0;\
        ";

        var labelEl = document.createElement("span");
        labelEl.textContent = label;
        labelEl.style.cssText = "color: " + LIGHT_TEXT + "; font-size: 13px;";

        var toggle = document.createElement("div");
        toggle.style.cssText = "\
            width: 40px; height: 22px; border-radius: 11px; cursor: pointer;\
            transition: background 0.2s; position: relative; flex-shrink: 0;\
        ";
        var knob = document.createElement("div");
        knob.style.cssText = "\
            width: 18px; height: 18px; border-radius: 50%; background: #fff;\
            position: absolute; top: 2px; left: 2px; transition: left 0.2s;\
        ";
        toggle.appendChild(knob);

        function updateUI(val) {
            if (val) {
                toggle.style.background = BLUE;
                knob.style.left = "20px";
            } else {
                toggle.style.background = "#666";
                knob.style.left = "2px";
            }
        }
        updateUI(settings[key]);

        toggle.addEventListener("click", function () {
            settings[key] = !settings[key];
            updateUI(settings[key]);
            saveSettings(settings);
            if (onChange) onChange(settings[key]);
        });

        wrapper.appendChild(labelEl);
        wrapper.appendChild(toggle);
        wrapper._updateUI = updateUI;
        return wrapper;
    }

    function createInputField(label, key, placeholder, isPassword) {
        var wrapper = document.createElement("div");
        wrapper.style.cssText = "\
            padding: 6px 0; display: flex; flex-direction: column; gap: 4px;\
        ";

        var labelEl = document.createElement("span");
        labelEl.textContent = label;
        labelEl.style.cssText = "color: " + LIGHT_TEXT + "; font-size: 13px;";

        var input = document.createElement("input");
        input.type = isPassword ? "password" : "text";
        input.value = settings[key] || "";
        input.placeholder = placeholder;
        input.style.cssText = "\
            width: 100%; box-sizing: border-box; padding: 6px 8px;\
            background: " + DARK_BG2 + "; border: 1px solid " + BORDER_COLOR + "; border-radius: 4px;\
            color: " + LIGHT_TEXT + "; font-size: 12px; outline: none;\
            font-family: \"Microsoft YaHei\", \"PingFang SC\", monospace;\
        ";
        input.addEventListener("focus", function () {
            input.style.borderColor = BLUE;
        });
        input.addEventListener("blur", function () {
            input.style.borderColor = BORDER_COLOR;
            settings[key] = input.value.trim();
            saveSettings(settings);
        });

        wrapper.appendChild(labelEl);
        wrapper.appendChild(input);
        return wrapper;
    }

    function makeDraggable(panel, handle) {
        var offsetX = 0, offsetY = 0, dragging = false;
        handle.style.cursor = "move";

        handle.addEventListener("mousedown", function (e) {
            if (e.target.tagName === "BUTTON" || e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.closest("button") || e.target.closest("input") || e.target.closest("textarea") || e.target.closest("[data-not-drag]")) {
                return;
            }
            dragging = true;
            var rect = panel.getBoundingClientRect();
            offsetX = e.clientX - rect.left;
            offsetY = e.clientY - rect.top;
            panel.style.transition = "none";
            e.preventDefault();
        });

        document.addEventListener("mousemove", function (e) {
            if (!dragging) return;
            var x = e.clientX - offsetX;
            var y = e.clientY - offsetY;
            var maxX = window.innerWidth - panel.offsetWidth;
            var maxY = window.innerHeight - panel.offsetHeight;
            x = Math.max(0, Math.min(x, maxX));
            y = Math.max(0, Math.min(y, maxY));
            panel.style.left = x + "px";
            panel.style.top = y + "px";
            panel.style.right = "auto";
        });

        document.addEventListener("mouseup", function () {
            if (dragging) {
                dragging = false;
                panel.style.transition = "";
            }
        });
    }

    function askAI(questionText) {
        return new Promise(function (resolve, reject) {
            var apiUrl = (settings.baseUrl.replace(/\/+$/, "")) + "/chat/completions";
            GM_xmlhttpRequest({
                method: "POST",
                anonymous: true,
                url: apiUrl,
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + settings.apiKey,
                },
                data: JSON.stringify({
                    model: settings.model,
                    ...(apiUrl === "https://api.deepseek.com/chat/completions"
                        ? { thinking: { type: "disabled" } } : {}),
                    messages: [
                        { role: "system", content: "你是一个考试答题助手。请根据题目内容直接给出正确答案，不需要解释过程。如果是选择题，请输出选项字母和对应内容。如果是判断题，请输出正确或错误。" },
                        { role: "user", content: questionText }
                    ],
                    temperature: 0.3,
                    max_tokens: 1000,
                }),
                timeout: 30000,
                onload: function (resp) {
                    if (resp.status < 200 || resp.status >= 300) {
                        reject(new Error("API HTTP " + resp.status));
                        return;
                    }
                    try {
                        var data = JSON.parse(resp.responseText);
                        if (data.choices && data.choices[0] && data.choices[0].message) {
                            resolve(data.choices[0].message.content.trim());
                        } else if (data.error) {
                            reject(new Error(data.error.message || "API返回错误"));
                        } else {
                            reject(new Error("API返回格式异常"));
                        }
                    } catch (e) {
                        reject(new Error("解析API响应失败: " + e.message));
                    }
                },
                onerror: function (err) {
                    reject(new Error("网络请求失败"));
                },
                ontimeout: function () {
                    reject(new Error("请求超时"));
                },
            });
        });
    }

    function createSmallNumberInput(key, defaultVal, step) {
        var input = document.createElement("input");
        input.type = "number";
        input.value = defaultVal;
        input.step = step || 0.5;
        input.min = 0.5;
        input.max = 60;
        input.style.cssText = "\
            width: 60px; box-sizing: border-box; padding: 4px 6px;\
            background: " + DARK_BG2 + "; border: 1px solid " + BORDER_COLOR + "; border-radius: 4px;\
            color: " + LIGHT_TEXT + "; font-size: 12px; outline: none;\
            font-family: \"Microsoft YaHei\", \"PingFang SC\", monospace;\
        ";
        input.addEventListener("focus", function () { input.style.borderColor = BLUE; });
        input.addEventListener("blur", function () {
            input.style.borderColor = BORDER_COLOR;
            var v = parseFloat(input.value);
            if (!isNaN(v) && v > 0) { settings[key] = v; saveSettings(settings); }
        });
        return input;
    }

    function buildPanel() {
        var container = document.createElement("div");
        container.id = "cx-exam-panel";
        container.style.cssText = "\
            position: fixed; top: 80px; right: 16px; z-index: 2147483646;\
            background: " + DARK_BG + "; border: 1px solid " + BORDER_COLOR + "; border-radius: 8px;\
            box-shadow: 0 4px 16px rgba(0,0,0,0.4);\
            font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;\
            user-select: none; display: flex; flex-direction: column;\
            width: 380px; max-height: 80vh;\
        ";

        // ========== HEADER ==========
        var header = document.createElement("div");
        header.id = "cx-header";
        header.style.cssText = "\
            display: flex; align-items: center; justify-content: space-between;\
            padding: 8px 12px; gap: 6px; flex-shrink: 0;\
        ";

        var title = document.createElement("span");
        title.textContent = "AI答题";
        title.title = "本地版 " + (typeof GM_info === "undefined" ? "1.0.0.7" : GM_info.script.version);
        title.style.cssText = "color: " + BLUE + "; font-size: 14px; font-weight: bold; white-space: nowrap;";

        var statusEl = document.createElement("span");
        statusEl.id = "cx-status";
        statusEl.style.cssText = "color: #888; font-size: 11px; flex: 1; text-align: center;";

        var collapseBtn = document.createElement("button");
        collapseBtn.id = "cx-collapse-btn";
        collapseBtn.textContent = "−";
        collapseBtn.title = "收起至标题栏";
        collapseBtn.style.cssText = "\
            width: 26px; height: 26px; border: none; background: transparent; cursor: pointer;\
            border-radius: 4px; display: flex; align-items: center; justify-content: center;\
            padding: 0; color: #888; font-size: 16px; line-height: 1; flex-shrink: 0; transition: color 0.2s;\
        ";
        collapseBtn.addEventListener("mouseenter", function () { collapseBtn.style.color = LIGHT_TEXT; });
        collapseBtn.addEventListener("mouseleave", function () { collapseBtn.style.color = "#888"; });

        var settingsBtn = document.createElement("button");
        settingsBtn.id = "cx-settings-btn";
        settingsBtn.title = "设置";
        settingsBtn.style.cssText = "\
            width: 26px; height: 26px; border: none; background: transparent; cursor: pointer;\
            border-radius: 4px; display: flex; align-items: center; justify-content: center;\
            padding: 0; color: #888; flex-shrink: 0; transition: color 0.2s;\
        ";
        settingsBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';

        header.appendChild(title);
        header.appendChild(statusEl);
        header.appendChild(collapseBtn);
        header.appendChild(settingsBtn);
        container.appendChild(header);

        // ========== BODY WRAPPER (shown when expanded) ==========
        var bodyWrapper = document.createElement("div");
        bodyWrapper.id = "cx-body-wrapper";
        bodyWrapper.style.cssText = "display: flex; flex-direction: column; overflow: hidden; border-top: 1px solid " + BORDER_COLOR + ";";
        container.appendChild(bodyWrapper);

        // ========== DETAIL VIEW ==========
        var detailView = document.createElement("div");
        detailView.id = "cx-detail-view";
        detailView.style.cssText = "display: flex; flex-direction: column;";

        var questionSection = document.createElement("div");
        questionSection.style.cssText = "padding: 10px 12px; border-bottom: 1px solid " + BORDER_COLOR + ";";
        var questionLabel = document.createElement("div");
        questionLabel.textContent = "当前题目";
        questionLabel.style.cssText = "color: " + BLUE + "; font-size: 12px; margin-bottom: 4px; font-weight: bold;";
        var questionText = document.createElement("div");
        questionText.id = "cx-question-text";
        questionText.style.cssText = "color: " + LIGHT_TEXT + "; font-size: 13px; line-height: 1.6; word-break: break-all; max-height: 150px; overflow-y: auto;";
        questionSection.appendChild(questionLabel);
        questionSection.appendChild(questionText);

        var answerSection = document.createElement("div");
        answerSection.style.cssText = "padding: 10px 12px; border-bottom: 1px solid " + BORDER_COLOR + ";";
        var answerLabel = document.createElement("div");
        answerLabel.textContent = "答案";
        answerLabel.style.cssText = "color: " + BLUE + "; font-size: 12px; margin-bottom: 4px; font-weight: bold;";
        var answerText = document.createElement("div");
        answerText.id = "cx-answer-text";
        answerText.style.cssText = "color: " + LIGHT_TEXT + "; font-size: 13px; line-height: 1.6; word-break: break-all; max-height: 200px; overflow-y: auto;";
        answerSection.appendChild(answerLabel);
        answerSection.appendChild(answerText);

        var controls = document.createElement("div");
        controls.style.cssText = "display: flex; gap: 6px; padding: 8px 12px; border-bottom: 1px solid " + BORDER_COLOR + "; flex-wrap: wrap;";
        var btnStyle = "background: " + DARK_BG2 + "; color: " + LIGHT_TEXT + "; border: 1px solid " + BORDER_COLOR + "; padding: 6px 10px; border-radius: 4px; cursor: pointer; font-size: 12px; font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;";

        var prevBtn = document.createElement("button");
        prevBtn.textContent = "◀"; prevBtn.title = "上一题"; prevBtn.style.cssText = btnStyle;
        var nextBtn = document.createElement("button");
        nextBtn.textContent = "▶"; nextBtn.title = "下一题"; nextBtn.style.cssText = btnStyle;
        var autoBtn = document.createElement("button");
        autoBtn.id = "cx-auto-btn"; autoBtn.textContent = "自动答题"; autoBtn.title = "从当前题开始自动答题";
        autoBtn.style.cssText = "background: " + BLUE + "; color: #fff; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer; font-size: 12px; font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;";
        var fetchBtn = document.createElement("button");
        fetchBtn.textContent = "获取答案"; fetchBtn.title = "AI获取答案";
        fetchBtn.style.cssText = "background: " + BLUE + "; color: #fff; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer; font-size: 12px; font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;";
        var copyAnsBtn = document.createElement("button");
        copyAnsBtn.textContent = "复制答案"; copyAnsBtn.title = "复制当前答案"; copyAnsBtn.style.cssText = btnStyle;
        var qlistBtn = document.createElement("button");
        qlistBtn.textContent = "题目列表"; qlistBtn.title = "查看全部题目"; qlistBtn.style.cssText = btnStyle;

        controls.appendChild(prevBtn);
        controls.appendChild(nextBtn);
        controls.appendChild(autoBtn);
        if (workPage) {
            var oneBtn = document.createElement("button");
            oneBtn.id = "cx-one-btn";
            oneBtn.textContent = "只答当前题";
            oneBtn.style.cssText = btnStyle;
            oneBtn.addEventListener("click", function () {
                if (autoRunning || !questions.length) return;
                if (!settings.apiKey) { showToast("请先在设置中填写 API Key"); return; }
                startAutoAnswer(true);
            });
            controls.appendChild(oneBtn);
            var imageBtn = document.createElement("button");
            imageBtn.id = "cx-import-image";
            imageBtn.textContent = "导入题图";
            imageBtn.title = "取图失败时，选择当前题的截图，包含题干和全部图片选项";
            imageBtn.style.cssText = btnStyle;
            imageBtn.hidden = true;
            var imageInput = document.createElement("input");
            imageInput.type = "file";
            imageInput.accept = "image/png,image/jpeg,image/gif,image/webp";
            imageInput.hidden = true;
            var imageQuestion;
            imageBtn.addEventListener("click", function () {
                if (autoRunning || !questions[currentIndex]?.images?.length) return;
                imageQuestion = questions[currentIndex];
                imageInput.value = "";
                imageInput.click();
            });
            imageInput.addEventListener("change", async function () {
                var file = imageInput.files[0];
                var question = imageQuestion;
                if (!file || !question) return;
                try {
                    if (file.size > 2_000_000) throw new Error("截图超过 2 MB，请裁剪");
                    var bytes = checkedImageBytes(await file.arrayBuffer());
                    var type = imageMediaType(bytes);
                    if (!type) throw new Error("请选择 PNG、JPEG、GIF 或 WebP 图片");
                    manualQuestionImages.set(question.element, await imageDataUrl(bytes, type));
                    showToast("已导入当前题截图。点击「只答当前题」开始。");
                } catch (error) {
                    showToast("导入题图失败：" + error.message);
                }
            });
            controls.appendChild(imageBtn);
            controls.appendChild(imageInput);
        }
        controls.appendChild(fetchBtn);
        controls.appendChild(copyAnsBtn);
        controls.appendChild(qlistBtn);

        // SETTINGS PANEL
        var settingsPanel = document.createElement("div");
        settingsPanel.id = "cx-settings-panel";
        settingsPanel.style.cssText = "display: none; flex-direction: column; padding: 10px 12px; border-bottom: 1px solid " + BORDER_COLOR + ";";
        settingsPanel.appendChild(createInputField("Base URL", "baseUrl", "https://api.deepseek.com", false));
        settingsPanel.appendChild(createInputField("API Key", "apiKey", "sk-...", true));
        settingsPanel.appendChild(createInputField("Model", "model", "deepseek-flash", false));

        // Delay settings
        var delayWrapper = document.createElement("div");
        delayWrapper.style.cssText = "padding: 6px 0;";
        var delayLabel = document.createElement("span");
        delayLabel.textContent = "选择前延迟(秒)";
        delayLabel.style.cssText = "color: " + LIGHT_TEXT + "; font-size: 13px; display: block; margin-bottom: 4px;";
        var delayRow1 = document.createElement("div");
        delayRow1.style.cssText = "display: flex; gap: 6px; align-items: center;";
        var preMin = createSmallNumberInput("preDelayMin", settings.preDelayMin, 0.5);
        var delaySep1 = document.createElement("span");
        delaySep1.textContent = "~"; delaySep1.style.cssText = "color: #888; font-size: 12px;";
        var preMax = createSmallNumberInput("preDelayMax", settings.preDelayMax, 0.5);
        delayRow1.appendChild(preMin); delayRow1.appendChild(delaySep1); delayRow1.appendChild(preMax);
        delayWrapper.appendChild(delayLabel); delayWrapper.appendChild(delayRow1);
        settingsPanel.appendChild(delayWrapper);

        var delayWrapper2 = document.createElement("div");
        delayWrapper2.style.cssText = "padding: 6px 0;";
        var delayLabel2 = document.createElement("span");
        delayLabel2.textContent = "选择后延迟(秒)";
        delayLabel2.style.cssText = "color: " + LIGHT_TEXT + "; font-size: 13px; display: block; margin-bottom: 4px;";
        var delayRow2 = document.createElement("div");
        delayRow2.style.cssText = "display: flex; gap: 6px; align-items: center;";
        var postMin = createSmallNumberInput("postDelayMin", settings.postDelayMin, 0.5);
        var delaySep2 = document.createElement("span");
        delaySep2.textContent = "~"; delaySep2.style.cssText = "color: #888; font-size: 12px;";
        var postMax = createSmallNumberInput("postDelayMax", settings.postDelayMax, 0.5);
        delayRow2.appendChild(postMin); delayRow2.appendChild(delaySep2); delayRow2.appendChild(postMax);
        delayWrapper2.appendChild(delayLabel2); delayWrapper2.appendChild(delayRow2);
        settingsPanel.appendChild(delayWrapper2);
        var reExtractBtn = document.createElement("button");
        reExtractBtn.textContent = "重新提取题目";
        reExtractBtn.style.cssText = "background: " + DARK_BG2 + "; color: " + LIGHT_TEXT + "; border: 1px solid " + BORDER_COLOR + "; padding: 6px 12px; border-radius: 4px; cursor: pointer; font-size: 12px; margin-top: 4px; font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;";
        reExtractBtn.addEventListener("click", function () {
            questions = extractQuestions();
            currentIndex = 0; answerCache = {};
            updateStatus(); refreshDetail();
            refreshQuestionList();
            showToast("已提取 " + questions.length + " 道题");
        });
        settingsPanel.appendChild(reExtractBtn);

        detailView.appendChild(questionSection);
        detailView.appendChild(answerSection);
        detailView.appendChild(controls);
        detailView.appendChild(settingsPanel);
        bodyWrapper.appendChild(detailView);

        // ========== LIST VIEW ==========
        var listView = document.createElement("div");
        listView.id = "cx-list-view";
        listView.style.cssText = "display: none; flex-direction: column;";

        var backBtn = document.createElement("button");
        backBtn.textContent = "← 返回";
        backBtn.title = "返回当前题目";
        backBtn.style.cssText = "background: transparent; color: " + BLUE + "; border: none; padding: 8px 12px; cursor: pointer; font-size: 13px; text-align: left; font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif; border-bottom: 1px solid " + BORDER_COLOR + ";";
        backBtn.addEventListener("mouseenter", function () { backBtn.style.color = LIGHT_TEXT; });
        backBtn.addEventListener("mouseleave", function () { backBtn.style.color = BLUE; });

        var questionList = document.createElement("div");
        questionList.id = "cx-question-list";
        questionList.style.cssText = "max-height: 350px; overflow-y: auto;";

        var copyAllBtn = document.createElement("button");
        copyAllBtn.textContent = "复制全部题目";
        copyAllBtn.style.cssText = "background: " + BLUE + "; color: #fff; border: none; padding: 6px 12px; margin: 8px 12px; border-radius: 4px; cursor: pointer; font-size: 12px; font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;";
        copyAllBtn.addEventListener("click", function () {
            if (questions.length === 0) { showToast("暂无题目"); return; }
            copyToClipboard(formatQuestions());
        });

        listView.appendChild(backBtn);
        listView.appendChild(questionList);
        listView.appendChild(copyAllBtn);
        bodyWrapper.appendChild(listView);

        document.body.appendChild(container);

        // ========== STATE ==========
        var expanded = true;
        var settingsOpen = false;

        function refreshQuestionList() {
            questionList.innerHTML = "";
            questions.forEach(function (q, i) {
                var item = document.createElement("div");
                item.textContent = "【" + (i + 1) + "】" + (q.text.length > 120 ? q.text.substring(0, 120) + "..." : q.text);
                item.style.cssText = "padding: 6px 8px; font-size: 12px; color: " + LIGHT_TEXT + "; cursor: pointer; border-bottom: 1px solid " + BORDER_COLOR + "; word-break: break-all; line-height: 1.5;";
                item.title = "跳转到此题";
                item.addEventListener("click", (function (idx) {
                    return function () { currentIndex = idx; showDetail(); refreshDetail(); };
                })(i));
                questionList.appendChild(item);
            });
        }

        function updateStatus() {
            statusEl.textContent = "共 " + questions.length + " 题";
        }

        function refreshDetail() {
            if (imageBtn) imageBtn.hidden = !questions[currentIndex]?.images?.length;
            if (questions.length === 0) {
                questionText.textContent = "未检测到题目，请点击\"重新提取题目\"";
                answerText.textContent = "";
                return;
            }
            if (currentIndex < 0) currentIndex = 0;
            if (currentIndex >= questions.length) currentIndex = questions.length - 1;
            questionText.textContent = questions[currentIndex].text;
            answerText.textContent = answerCache[currentIndex] || "";
            updateStatus();
        }

        function showDetail() {
            detailView.style.display = "flex";
            listView.style.display = "none";
        }

        function showList() {
            detailView.style.display = "none";
            listView.style.display = "flex";
            refreshQuestionList();
        }

        // ========== AUTO ANSWER ==========
        var autoRunning = false;
        var activeRun = 0;

        function startAutoAnswer(oneOnly) {
            autoRunning = true;
            autoBtn.textContent = "停止答题";
            autoBtn.style.background = "#e74c3c";
            showDetail();
            runAutoAnswer(++activeRun, oneOnly);
        }

        function stopAutoAnswer() {
            autoRunning = false;
            activeRun++;
            autoBtn.textContent = "自动答题";
            autoBtn.style.background = BLUE;
        }

        async function runAutoAnswer(run, oneOnly) {
            var batch = questions.slice(currentIndex, oneOnly ? currentIndex + 1 : undefined);
            var start = currentIndex;
            var succeeded = 0;
            var failed = 0;
            for (var offset = 0; offset < batch.length; offset++) {
                if (run !== activeRun) return;
                var i = start + offset;
                var question = batch[offset];
                currentIndex = i;
                refreshDetail();
                question.element.scrollIntoView({ behavior: "smooth", block: "center" });

                var progress = "答题中 (" + (offset + 1) + "/" + batch.length + ") ";
                updateStatusEl(progress + "等待");
                await sleep(Math.round(randomBetween(settings.preDelayMin * 1000, settings.preDelayMax * 1000)));
                if (run !== activeRun) return;

                updateStatusEl(progress + "AI 思考中");
                try {
                    if (workPage && !question.objective && !question.fieldCount) throw new Error("此题型或编辑器暂不可填写");
                    if (question.images?.length) updateStatusEl(progress + "正在读取题图");
                    var content = await questionContent(question);
                    if (run !== activeRun) return;
                    if (Array.isArray(content)) updateStatusEl(progress + "DeepSeek 正在读图解题");
                    var result = await askAIForJson(content);
                    if (run !== activeRun) return;
                    var applied = question.element.isConnected && (workPage && !question.objective
                        ? fillWorkText(question, result.answer) : clickOption(question.element, result.answer, question.type));
                    if (!applied) {
                        throw new Error("答案与页面填写或选中状态未能匹配。模型答案：" + result.raw);
                    }
                    succeeded++;
                    answerCache[i] = result.raw;
                    updateStatusEl(progress + "已核对页面答案");
                } catch (error) {
                    if (run !== activeRun) return;
                    failed++;
                    answerCache[i] = "处理失败：" + error.message;
                    updateStatusEl(progress + "失败");
                }
                if (currentIndex === i) answerText.textContent = answerCache[i];
                await sleep(Math.round(randomBetween(settings.postDelayMin * 1000, settings.postDelayMax * 1000)));
            }
            if (run !== activeRun) return;
            stopAutoAnswer();
            var summary = "已核对 " + succeeded + " / " + batch.length + " 题，失败 " + failed + " 题";
            updateStatusEl(summary);
            showToast(summary);
        }

        function updateStatusEl(text) {
            statusEl.textContent = text;
        }

        // ========== EVENT HANDLERS ==========
        collapseBtn.addEventListener("click", function () {
            expanded = !expanded;
            if (expanded) {
                bodyWrapper.style.display = "flex";
                collapseBtn.textContent = "−";
                collapseBtn.title = "收起至标题栏";
            } else {
                bodyWrapper.style.display = "none";
                collapseBtn.textContent = "□";
                collapseBtn.title = "展开面板";
            }
        });

        settingsBtn.addEventListener("click", function () {
            settingsOpen = !settingsOpen;
            if (settingsOpen) { settingsPanel.style.display = "flex"; settingsBtn.style.color = BLUE; }
            else { settingsPanel.style.display = "none"; settingsBtn.style.color = "#888"; }
        });

        prevBtn.addEventListener("click", function () { if (currentIndex > 0) { currentIndex--; refreshDetail(); } });
        nextBtn.addEventListener("click", function () { if (currentIndex < questions.length - 1) { currentIndex++; refreshDetail(); } });

        autoBtn.addEventListener("click", function () {
            if (questions.length === 0) { showToast("暂无题目"); return; }
            if (!settings.apiKey) { showToast("请先在设置中填写 API Key"); return; }
            if (autoRunning) { stopAutoAnswer(); updateStatusEl("已停止"); }
            else { startAutoAnswer(); }
        });

        fetchBtn.addEventListener("click", function () {
            if (questions.length === 0) { showToast("暂无题目"); return; }
            if (!settings.apiKey) { showToast("请先在设置中填写 API Key"); return; }
            answerText.textContent = "AI思考中...";
            fetchBtn.disabled = true; fetchBtn.textContent = "查询中...";
            questionContent(questions[currentIndex]).then(askAI).then(function (ans) {
                answerCache[currentIndex] = ans;
                answerText.textContent = ans;
                fetchBtn.disabled = false; fetchBtn.textContent = "获取答案";
            })["catch"](function (err) {
                answerText.textContent = "请求失败: " + err.message;
                fetchBtn.disabled = false; fetchBtn.textContent = "获取答案";
                showToast(err.message);
            });
        });

        copyAnsBtn.addEventListener("click", function () {
            var ans = answerText.textContent;
            if (!ans || ans === "AI思考中..." || ans.indexOf("请求失败") === 0) { showToast("暂无答案可复制"); return; }
            copyToClipboard(ans);
        });

        qlistBtn.addEventListener("click", showList);
        backBtn.addEventListener("click", showDetail);

        makeDraggable(container, header);

        questions = extractQuestions();
        updateStatus();
        refreshDetail();
        refreshQuestionList();

        return { container: container };
    }

    function init() {
        buildPanel();

        // Watch for DOM changes (dynamic loading of questions)
        var observer = new MutationObserver(function () {
            var newQuestions = extractQuestions();
            if (newQuestions.length !== questions.length) {
                questions = newQuestions;
                currentIndex = 0;
                answerCache = {};
                var statusEl = document.getElementById("cx-status");
                if (statusEl) statusEl.textContent = "共 " + questions.length + " 题";
            }
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true,
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
