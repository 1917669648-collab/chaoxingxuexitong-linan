// ==UserScript==
// @name         超星学习通-授权练习 AI 答题助手（本地版）
// @version      1.0.1.0
// @description  用于明确允许 AI 与自动化的练习。
// @author       CodingAQ
// @match        https://*.chaoxing.com/*
// @noframes
// @grant        unsafeWindow
// @grant        GM_setValue
// @grant        GM_info
// @grant        GM_getValue
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @connect      *
// @match        http://127.0.0.1/exam-ans/mooc2/exam/local-practice
// @downloadURL  none
// @run-at       document-end
// ==/UserScript==

(function () {
    "use strict";

    if (location.hostname === "127.0.0.1" && location.port !== "18765") return;

    const workPage = /^(?:\/mooc-ans)?\/mooc2\/work\/dowork$/.test(location.pathname);
    const examPage = /^\/exam-ans\/mooc2\/exam\//.test(location.pathname);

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

    let settings;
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

    function deepSeekEndpoint() {
        return /^https:\/\/api\.deepseek\.com(?:\/v1)?\/*$/i.test(settings.baseUrl);
    }

    function requestAnswer(content, structured, textAnswer) {
        var deepSeek = deepSeekEndpoint();
        var prompt = structured
            ? "请先核对完整题干、条件、单位和全部选项。附图是当前题的完整截图，以截图中的公式和选项为准。独立求解并复核后，仅返回 JSON。单选：{\"answer\":\"A\"}；多选：{\"answer\":[\"A\",\"C\"]}；判断：{\"answer\":\"正确\"} 或 {\"answer\":\"错误\"}；填空：{\"answer\":[\"第一空\",\"第二空\"]}，按题目空数及顺序；简答：{\"answer\":\"答案与必要步骤\"}，使用纯文本和数学符号。题面不清或条件不全时返回 {\"answer\":null,\"reason\":\"简述原因\"}，不要猜测。"
            : "先核对完整题干、条件和选项。附图是当前题的完整截图，以其中的公式和选项为准。独立求解并复核后，给出答案与必要依据。题面不清或条件不全时，请指出缺少什么。";
        var options = deepSeek ? {
            thinking: { type: "enabled" },
            reasoning_effort: "high",
            max_tokens: 16384,
            ...(structured ? { response_format: { type: "json_object" } } : {}),
        } : { temperature: structured ? 0.2 : 0.3, max_tokens: structured ? (textAnswer ? 1200 : 500) : 1000 };

        return new Promise(function (resolve, reject) {
            GM_xmlhttpRequest({
                method: "POST",
                anonymous: true,
                url: settings.baseUrl.replace(/\/+$/, "") + "/chat/completions",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + settings.apiKey,
                },
                data: JSON.stringify({
                    model: settings.model,
                    messages: [{ role: "system", content: prompt }, { role: "user", content: content }],
                    ...options,
                }),
                timeout: deepSeek ? 120000 : 30000,
                onload: function (response) {
                    try {
                        if (response.status < 200 || response.status >= 300) throw new Error("API HTTP " + response.status);
                        var choice = JSON.parse(response.responseText).choices?.[0];
                        if (choice?.finish_reason === "length") throw new Error("模型输出被截断，本题未填写");
                        if (choice?.finish_reason && choice.finish_reason !== "stop") throw new Error("模型未完成回答");
                        var answer = choice?.message?.content?.trim();
                        if (!answer) throw new Error("模型未返回最终答案");
                        if (!structured) { resolve(answer); return; }
                        var parsed = parseAiJson(answer);
                        if (!parsed || !Object.prototype.hasOwnProperty.call(parsed, "answer")) {
                            throw new Error("AI 未返回可用的答案 JSON");
                        }
                        if (parsed.answer === null) {
                            throw new Error(typeof parsed.reason === "string" ? parsed.reason : "模型无法确认题意");
                        }
                        resolve({ answer: parsed.answer, raw: answer });
                    } catch (error) {
                        reject(error);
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

        var options = questionOptions(questionEl);

        var judgement = type === "判断" || keys.includes("true") || keys.includes("false");
        var entries = options.map(function (el) {
            var input = el.matches("input") ? el : el.querySelector("input[type='radio'], input[type='checkbox']");
            var label = optionContent(el);
            var kind = input?.type || el.getAttribute("role") ||
                (el.matches(".before-after") ? "checkbox" : "");
            var key = optionKey(label.textContent, judgement) || optionKey(el.textContent, judgement);
            var marker = el.matches("input") ? el.value : el.querySelector(".num_option[data], .num_option_dx[data]")?.getAttribute("data");
            if (!judgement && /^[A-Z]$/i.test(marker || "")) key = marker.toUpperCase();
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

    function questionOptions(question) {
        var styled = Array.from(question.querySelectorAll(workPage ? ".answerBg" : ".answerBg, .before-after"));
        if (styled.length) {
            return styled.filter(function (option) {
                return !styled.some(function (other) { return other !== option && other.contains(option); });
            });
        }
        return Array.from(question.querySelectorAll("input[type='radio'], input[type='checkbox']"));
    }

    function optionContent(option) {
        return option.matches("input")
            ? (option.labels?.[0] || option.closest("li") || option.parentElement)
            : (option.querySelector(".answer_p") || option);
    }

    const editorWrapper = ".textDIV, .eidtDiv, .Cy_ulTk";
    function questionFields(question) {
        return Array.from(question.querySelectorAll("textarea, input[type='text'], [contenteditable='true']"))
            .filter(function (field) {
                if (field.disabled || field.readOnly || field.closest("h3, .Cy_TItle, .Zy_TItle, .answerBg, .edui-toolbar")) return false;
                return field.offsetParent !== null || field.matches("textarea[name], textarea[id]") &&
                    !!field.closest(editorWrapper);
            });
    }

    function readQuestion(element) {
        var title = element.querySelector("h3") || element.querySelector(".Cy_TItle, .Zy_TItle");
        var label = title?.querySelector(".colorShallow")?.textContent ||
            (title || element).textContent.trim().slice(0, 32);
        var type = label.match(/单选|多选|判断|填空|简答|问答/)?.[0] || "";
        var textAnswer = ["填空", "简答", "问答"].includes(type);
        var options = questionOptions(element);
        var images = [];
        var fields = textAnswer ? questionFields(element) : [];
        var readyFields = fields.length && fields.every(function (field) {
            return field.offsetParent !== null || !!findQuestionEditor(field);
        });
        var text = readQuestionContent(title || element, images);
        if (title) {
            text = [text].concat(options.map(function (option) {
                var content = readQuestionContent(option.matches("input") ? optionContent(option) : option, images);
                var marker = option.matches("input") ? option.value :
                    option.querySelector(".num_option[data], .num_option_dx[data]")?.getAttribute("data");
                var letter = /^[A-Z]$/i.test(marker || "") ? marker.toUpperCase() : optionKey(option.textContent, false);
                return letter && optionKey(content, false) !== letter ? letter + ". " + content : content;
            })).join("\n");
        }
        if (!text.trim() && !images.length) return null;
        if (type === "填空") text += "\n填写空数：" + fields.length;
        return { element: element, type: type, textAnswer: textAnswer, fieldCount: readyFields ? fields.length : 0,
            canSelect: options.some(function (option) {
                return !option.matches(":disabled, [aria-disabled='true']") &&
                    !option.querySelector("input:disabled") && !option.closest("[inert], [hidden]") &&
                    option.getClientRects().length > 0;
            }), text: text, needsScreenshot: images.length > 0,
            visuals: images.map(function (node) {
                var source = node.getAttribute("src") || "";
                var srcset = node.getAttribute("srcset") || "";
                return [node, source, srcset, srcset ? node.currentSrc : ""];
            }),
            screenshotNodes: title ? [title, ...options.map(function (option) {
                return option.matches("input") ? optionContent(option) : option;
            })] : (textAnswer ? [] : [element]) };
    }

    function readQuestionContent(node, images) {
        var clone = node.cloneNode(true);
        var originalImages = node.querySelectorAll("img, svg, canvas");
        clone.querySelectorAll("img, svg, canvas").forEach(function (image, index) {
            if (originalImages[index].closest(".num_option, .num_option_dx, .edui-editor, .edui-toolbar")) {
                image.remove();
                return;
            }
            var formula = (image.getAttribute("data-latex") || image.getAttribute("data-tex") || "").trim();
            images.push(originalImages[index]);
            if (formula) {
                image.replaceWith(" " + formula + " ");
                return;
            }
            image.replaceWith(" [图 " + images.length + "] ");
        });
        clone.querySelectorAll("script, style, input, textarea, .edui-editor").forEach(function (child) { child.remove(); });
        return clone.textContent.replace(/var\s+wordNum[^;]*;|window\.UEDITOR_CONFIG[^;]*;/g, "").trim().replace(/\s+/g, " ");
    }


    const manualQuestionImages = new WeakMap();

    function sharedTabFor(questionsToAnswer) {
        if (!questionsToAnswer.some(function (question) {
            return question.needsScreenshot && !manualQuestionImages.has(question.element);
        })) return Promise.resolve(null);
        if (!deepSeekEndpoint() || settings.model !== "deepseek-flash") {
            return Promise.reject(new Error("截图读题需要官方 deepseek-flash"));
        }
        if (!globalThis.CropTarget?.fromElement || !navigator.mediaDevices?.getDisplayMedia) {
            return Promise.reject(new Error("当前浏览器无法裁切标签页，请导入当前题完整截图"));
        }
        return navigator.mediaDevices.getDisplayMedia({
            video: { displaySurface: "browser" }, audio: false, preferCurrentTab: true,
            selfBrowserSurface: "include", monitorTypeSurfaces: "exclude",
        }).catch(function () {
            throw new Error("未授权截图。请选择当前标签页，或导入当前题完整截图");
        });
    }

    function stopSharing(stream) {
        stream?.getTracks().forEach(function (track) { track.stop(); });
    }

    async function questionContent(question, stream) {
        ensureQuestionUnchanged(question);
        var screenshot = manualQuestionImages.get(question.element);
        if (!question.needsScreenshot && !screenshot) return question.text;
        if (!deepSeekEndpoint() || settings.model !== "deepseek-flash") {
            throw new Error("截图读题需要官方 deepseek-flash");
        }
        screenshot = screenshot ? await screenshot : await screenshotQuestion(question, stream);
        ensureQuestionUnchanged(question);
        return [
            { type: "text", text: question.text + "\n附图是当前题的完整截图，包含题干和选项。请按对应位置核对。" },
            { type: "image_url", image_url: { url: screenshot, detail: "original" } },
        ];
    }

    async function screenshotQuestion(question, stream) {
        var track = stream?.getVideoTracks()[0];
        if (!track?.cropTo || track.readyState !== "live" || track.getSettings().displaySurface !== "browser") {
            throw new Error("请选择当前标签页，或导入当前题完整截图");
        }

        if (!question.screenshotNodes.length) throw new Error("无法定位完整题干，请导入当前题完整截图");
        var target = document.createElement("div");
        target.style.cssText = "position:fixed;pointer-events:none;z-index:2147483645;background:rgba(255,255,255,0.01);";
        var video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        var covered = ["cx-exam-panel", "cx-launcher", "cx-toast"]
            .map(function (id) { return document.getElementById(id); }).filter(Boolean)
            .map(function (element) {
                var visibility = element.style.visibility;
                element.style.visibility = "hidden";
                return [element, visibility];
            });
        var timer;
        var expired = false;
        try {
            question.screenshotNodes[0].scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
            var rects = question.screenshotNodes.map(function (node) {
                if (!node.isConnected || !node.getClientRects().length) throw new Error("题干或选项尚未完整显示，请导入完整截图");
                var bounds = node.getBoundingClientRect();
                for (var parent = node.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
                    var overflow = getComputedStyle(parent);
                    var area = parent.getBoundingClientRect();
                    if ((/auto|scroll|hidden|clip/.test(overflow.overflowY) &&
                        (bounds.top < area.top - 1 || bounds.bottom > area.bottom + 1)) ||
                        (/auto|scroll|hidden|clip/.test(overflow.overflowX) &&
                        (bounds.left < area.left - 1 || bounds.right > area.right + 1))) {
                        throw new Error("题目被页面容器裁切，请导入完整截图");
                    }
                }
                return bounds;
            });
            var left = Math.floor(Math.min(...rects.map(function (rect) { return rect.left; })));
            var top = Math.floor(Math.min(...rects.map(function (rect) { return rect.top; })));
            var width = Math.ceil(Math.max(...rects.map(function (rect) { return rect.right; }))) - left;
            var height = Math.ceil(Math.max(...rects.map(function (rect) { return rect.bottom; }))) - top;
            if (left < 0 || top < 0 || width < 8 || height < 8 ||
                left + width > document.documentElement.clientWidth || top + height > window.innerHeight) {
                throw new Error("当前题超出可见范围，请缩小页面或导入完整截图");
            }
            var fullyVisible = rects.every(function (bounds) {
                var inset = Math.min(4, bounds.width / 4, bounds.height / 4);
                var y = bounds.top + bounds.height / 2;
                return [bounds.left + inset, bounds.left + bounds.width / 2, bounds.right - inset].every(function (x) {
                    return question.element.contains(document.elementFromPoint(x, y));
                });
            });
            if (!fullyVisible) throw new Error("题干或选项被其他内容遮挡，请导入完整截图");
            Object.assign(target.style, { left: left + "px", top: top + "px", width: width + "px", height: height + "px" });
            document.body.appendChild(target);
            var timeout = new Promise(function (_resolve, reject) {
                timer = setTimeout(function () {
                    expired = true;
                    reject(new Error("标签页截图超时，请导入完整截图"));
                    stopSharing(stream);
                }, 5000);
            });
            var capture = async function () {
                try {
                    await track.cropTo(await globalThis.CropTarget.fromElement(target));
                } catch (error) {
                    throw new Error("无法裁切当前标签页，请确认共享的是此标签页，或导入完整截图");
                }
                if (expired) return null;
                video.srcObject = stream;
                await video.play();
                if (expired) return null;
                if (!question.screenshotNodes.every(function (node, index) {
                    var before = rects[index];
                    var now = node.getBoundingClientRect();
                    return node.isConnected && Math.abs(before.left - now.left) <= 1 &&
                        Math.abs(before.top - now.top) <= 1 && Math.abs(before.width - now.width) <= 1 &&
                        Math.abs(before.height - now.height) <= 1;
                })) throw new Error("截图期间题目位置变化，请重试或导入完整截图");
                var w = video.videoWidth;
                var h = video.videoHeight;
                if (!w || !h || Math.abs(w / h / (width / height) - 1) > 0.1) {
                    throw new Error("截图尺寸与当前题不匹配，请导入完整截图");
                }
                var canvas = document.createElement("canvas");
                canvas.width = w;
                canvas.height = h;
                canvas.getContext("2d").drawImage(video, 0, 0);
                var image = canvas.toDataURL("image/png");
                if (!image.startsWith("data:image/png;base64,") || image.length > 12_000_000) {
                    throw new Error("题目截图无法编码或过大，请导入完整截图");
                }
                return image;
            };
            return await Promise.race([capture(), timeout]);
        } finally {
            clearTimeout(timer);
            video.pause();
            video.srcObject = null;
            target.remove();
            covered.forEach(function ([element, visibility]) { element.style.visibility = visibility; });
        }
    }

    function imageDataUrl(bytes, type) {
        return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(reader.result); };
            reader.onerror = function () { reject(new Error("题图编码失败")); };
            reader.readAsDataURL(new Blob([bytes], { type: type }));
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

    function findQuestionEditor(field) {
        var page = typeof unsafeWindow === "undefined" ? window : unsafeWindow;
        var editors = Object.values(page.UE?.instants || {});
        var keys = [field.name, field.id].filter(Boolean);
        var editor = editors.find(function (instance) {
            return keys.includes(instance.key) || (!!field.id && instance.container?.id === field.id);
        });
        if (!editor) {
            var wrapper = field.closest(editorWrapper);
            var mounted = editors.filter(function (instance) {
                return !!wrapper && !!instance.container && wrapper.contains(instance.container);
            });
            if (mounted.length === 1) editor = mounted[0];
        }
        return editor?.isReady && typeof editor.sync === "function" ? editor : null;
    }


    function fillTextAnswer(question, answer) {
        var fields = questionFields(question.element);
        var values = question.type === "填空" ? answer : [answer];
        if (!Array.isArray(values) || !fields.length || values.length !== fields.length ||
            values.some(function (value) { return typeof value !== "string" || !value.trim() || value.length > 9000; })) return false;
        var writers = fields.map(function (field) {
            if (field.offsetParent === null && field.matches("textarea[name], textarea[id]")) {
                var editor = findQuestionEditor(field);
                if (!editor) return null;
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
        var items = Array.from(document.querySelectorAll(".questionLi")).filter(function (item) {
            return !item.querySelector(".questionLi") && (workPage || !item.querySelector(".TiMu"));
        });
        if (!items.length && !workPage) {
            items = Array.from(document.querySelectorAll(".TiMu")).filter(function (item) {
                return !item.querySelector(".questionLi") && (workPage || !item.querySelector(".TiMu"));
            });
        }
        return items.map(readQuestion).filter(Boolean);
    }


    function canApplyQuestion(question) {
        if (!question?.element.isConnected) return false;
        if (question.textAnswer) return question.fieldCount > 0;
        return question.canSelect && (examPage || ["单选", "多选", "判断"].includes(question.type));
    }

    function sameQuestion(previous, current) {
        return previous && current && previous.element === current.element &&
            previous.text === current.text && previous.fieldCount === current.fieldCount &&
            previous.visuals.length === current.visuals.length && previous.visuals.every(function (visual, index) {
                return visual.every(function (value, part) { return value === current.visuals[index][part]; });
            });
    }

    function ensureQuestionUnchanged(question) {
        var fresh = question.element.isConnected && readQuestion(question.element);
        if (!sameQuestion(question, fresh)) throw new Error("题目或图片已变化，请重新扫描");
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
        input.value = isPassword ? "" : settings[key] || "";
        var passwordChanged = false;
        if (isPassword) {
            input.autocomplete = "off";
            input.addEventListener("input", function () { passwordChanged = true; });
        }
        input.placeholder = isPassword && settings[key] ? "已保存，输入可替换" : placeholder;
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
            if (isPassword && !passwordChanged) return;
            settings[key] = input.value.trim();
            saveSettings(settings);
            if (isPassword) {
                input.value = "";
                input.placeholder = settings[key] ? "已保存，输入可替换" : placeholder;
                passwordChanged = false;
            }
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
        settings = loadSettings();
        var container = document.createElement("div");
        container.id = "cx-exam-panel";
        container.style.cssText = "\
            position: fixed; top: 80px; right: 16px; z-index: 2147483646;\
            background: " + DARK_BG + "; border: 1px solid " + BORDER_COLOR + "; border-radius: 8px;\
            box-shadow: 0 4px 16px rgba(0,0,0,0.4);\
            font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;\
            user-select: none; display: flex; flex-direction: column;\
            width: min(380px, calc(100vw - 32px)); max-height: 80vh;\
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
        title.title = "本地版 " + (typeof GM_info === "undefined" ? "1.0.1.0" : GM_info.script.version);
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
        var oneBtn = document.createElement("button");
        oneBtn.id = "cx-one-btn";
        oneBtn.textContent = "只答当前题";
        oneBtn.style.cssText = btnStyle;
        oneBtn.addEventListener("click", function () {
            if (autoRunning || fetchingAnswer || !canApplyQuestion(questions[currentIndex])) return;
            if (!settings.apiKey) { showToast("请先在设置中填写 API Key"); return; }
            startAutoAnswer(true);
        });
        controls.appendChild(oneBtn);
        var imageBtn = document.createElement("button");
        imageBtn.id = "cx-import-image";
        imageBtn.textContent = "导入题图";
        imageBtn.title = "导入完整截图，包含当前题题干和全部选项";
        imageBtn.style.cssText = btnStyle;
        imageBtn.hidden = true;
        var imageInput = document.createElement("input");
        imageInput.type = "file";
        imageInput.accept = "image/png,image/jpeg,image/gif,image/webp";
        imageInput.hidden = true;
        var imageQuestion;
        imageBtn.addEventListener("click", function () {
            if (autoRunning || fetchingAnswer || !canApplyQuestion(questions[currentIndex])) return;
            imageQuestion = questions[currentIndex];
            imageInput.value = "";
            imageInput.click();
        });
        imageInput.addEventListener("change", async function () {
            var file = imageInput.files[0];
            var question = imageQuestion;
            if (!file || !question) return;
            var previous = manualQuestionImages.get(question.element);
            var upload = (async function () {
                if (file.size > 2_000_000) throw new Error("截图超过 2 MB，请裁切多余区域");
                var bytes = checkedImageBytes(await file.arrayBuffer());
                var type = imageMediaType(bytes);
                if (!type) throw new Error("请选择 PNG、JPEG、GIF 或 WebP 图片");
                return imageDataUrl(bytes, type);
            })();
            manualQuestionImages.set(question.element, upload);
            try {
                await upload;
                showToast("已导入当前题截图。点击「只答当前题」开始。");
            } catch (error) {
                if (manualQuestionImages.get(question.element) === upload) {
                    if (previous) manualQuestionImages.set(question.element, previous);
                    else manualQuestionImages.delete(question.element);
                }
                showToast("导入题图失败：" + error.message);
            }
        });
        controls.appendChild(imageBtn);
        controls.appendChild(imageInput);
        controls.appendChild(fetchBtn);
        controls.appendChild(copyAnsBtn);
        controls.appendChild(qlistBtn);
        var scanBtn = document.createElement("button");
        scanBtn.id = "cx-scan-page";
        scanBtn.type = "button";
        scanBtn.textContent = "扫描本页";
        scanBtn.style.cssText = btnStyle;
        scanBtn.addEventListener("click", scanCurrentPage);
        controls.appendChild(scanBtn);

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
        reExtractBtn.addEventListener("click", scanCurrentPage);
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
        var answerableCount = 0;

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
            statusEl.textContent = questions.length
                ? "找到 " + questions.length + " 题 · 可答 " + answerableCount + " 题"
                : "未找到可识别题目";
        }

        function refreshDetail() {
            var question = questions[currentIndex];
            var answerable = canApplyQuestion(question);
            imageBtn.hidden = !answerable;
            oneBtn.disabled = !answerable || autoRunning || fetchingAnswer;
            fetchBtn.disabled = !answerable || autoRunning || fetchingAnswer;
            autoBtn.disabled = !answerableCount && !autoRunning;
            settingsBtn.disabled = !answerableCount;
            updateStatus();

            if (!question) {
                questionText.textContent = "当前页面未识别到题目。进入答题页后可重新扫描。";
                answerText.textContent = "";
                return;
            }
            questionText.textContent = question.text;
            answerText.textContent = answerCache[currentIndex] ||
                (answerable ? "" : "检测到题目，但没有可确认的答题控件。");
        }

        function scanCurrentPage() {
            if (autoRunning || fetchingAnswer) return;
            var next = extractQuestions();
            var previousByElement = new Map(questions.map(function (question) { return [question.element, question]; }));
            next.forEach(function (question) {
                if (!sameQuestion(previousByElement.get(question.element), question)) manualQuestionImages.delete(question.element);
            });
            if (next.length !== questions.length || next.some(function (question, index) {
                return !sameQuestion(questions[index], question);
            })) {
                currentIndex = 0;
                answerCache = {};
            }
            questions = next;
            answerableCount = questions.filter(canApplyQuestion).length;
            if (!answerableCount && settingsOpen) {
                settingsOpen = false;
                settingsPanel.style.display = "none";
                settingsBtn.style.color = "#888";
            }
            showDetail();
            refreshDetail();
            refreshQuestionList();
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
        var fetchingAnswer = false;

        var autoStream;
        async function startAutoAnswer(oneOnly) {
            var start = currentIndex;
            var batch = questions.slice(start, oneOnly ? start + 1 : undefined);
            var run = ++activeRun;
            autoRunning = true;
            autoBtn.textContent = "停止答题";
            autoBtn.style.background = "#e74c3c";
            oneBtn.disabled = true;
            fetchBtn.disabled = true;
            showDetail();
            var stream;
            try {
                stream = await sharedTabFor(batch.filter(canApplyQuestion));
                if (run !== activeRun) return;
                autoStream = stream;
                await runAutoAnswer(run, batch, start, stream);
            } catch (error) {
                if (run === activeRun) {
                    stopAutoAnswer();
                    answerText.textContent = error.message;
                    updateStatusEl("未开始答题");
                }
            } finally {
                if (autoStream === stream) autoStream = null;
                stopSharing(stream);
            }
        }


        function stopAutoAnswer() {
            autoRunning = false;
            activeRun++;
            stopSharing(autoStream);
            autoStream = null;
            autoBtn.textContent = "自动答题";
            autoBtn.style.background = BLUE;
            var answerable = canApplyQuestion(questions[currentIndex]);
            oneBtn.disabled = !answerable;
            fetchBtn.disabled = !answerable;
        }

        async function runAutoAnswer(run, batch, start, stream) {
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
                    if (!canApplyQuestion(question)) throw new Error("此题型或编辑器暂不可填写");
                    if (question.needsScreenshot) updateStatusEl(progress + "正在截取当前完整题目");
                    var content = await questionContent(question, stream);
                    if (run !== activeRun) return;
                    if (Array.isArray(content)) updateStatusEl(progress + "DeepSeek 正在读图解题");
                    var result = await requestAnswer(content, true, question.textAnswer);
                    if (run !== activeRun) return;
                    ensureQuestionUnchanged(question);
                    var applied = question.textAnswer
                        ? fillTextAnswer(question, result.answer) : clickOption(question.element, result.answer, question.type);
                    if (!applied) {
                        throw new Error("答案与页面填写或选中状态未能匹配。模型答案：" + result.raw);
                    }
                    succeeded++;
                    answerCache[i] = result.raw;
                    updateStatusEl(progress + "已核对填写状态");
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
            if (fetchingAnswer) return;
            if (questions.length === 0) { showToast("暂无题目"); return; }
            if (!settings.apiKey) { showToast("请先在设置中填写 API Key"); return; }
            if (autoRunning) { stopAutoAnswer(); updateStatusEl("已停止"); }
            else { startAutoAnswer(); }
        });

        fetchBtn.addEventListener("click", async function () {
            var index = currentIndex;
            var question = questions[index];
            if (fetchingAnswer || autoRunning || !canApplyQuestion(question)) return;
            if (!settings.apiKey) { showToast("请先在设置中填写 API Key"); return; }
            fetchingAnswer = true;
            answerText.textContent = "AI思考中...";
            oneBtn.disabled = true;
            fetchBtn.disabled = true;
            fetchBtn.textContent = "查询中...";
            var stream;
            try {
                stream = await sharedTabFor([question]);
                var content = await questionContent(question, stream);
                stopSharing(stream);
                stream = null;
                answerCache[index] = await requestAnswer(content, false, question.textAnswer);
            } catch (error) {
                answerCache[index] = "请求失败: " + error.message;
            } finally {
                stopSharing(stream);
                fetchingAnswer = false;
                fetchBtn.textContent = "获取答案";
                refreshDetail();
            }
        });


        copyAnsBtn.addEventListener("click", function () {
            var ans = answerText.textContent;
            if (!ans || ans === "AI思考中..." || ans.indexOf("请求失败") === 0) { showToast("暂无答案可复制"); return; }
            copyToClipboard(ans);
        });

        qlistBtn.addEventListener("click", showList);
        backBtn.addEventListener("click", showDetail);

        makeDraggable(container, header);

        return { container: container, scan: scanCurrentPage };
    }

    function init() {
        if (document.getElementById("cx-launcher")) return;

        var launcher = document.createElement("button");
        launcher.id = "cx-launcher";
        launcher.type = "button";
        launcher.textContent = "AI";
        launcher.title = "扫描本页题目";
        launcher.setAttribute("aria-label", "打开 AI 答题面板并扫描本页");
        launcher.setAttribute("aria-controls", "cx-exam-panel");
        launcher.setAttribute("aria-expanded", "false");
        launcher.style.cssText = "position:fixed!important;right:16px!important;bottom:20px!important;z-index:2147483647!important;" +
            "width:48px!important;height:48px!important;padding:0!important;display:grid;place-items:center;" +
            "border:1px solid #a6cdff;border-radius:50%;background:#1959a8;color:white;" +
            "font:700 14px system-ui;cursor:pointer;box-shadow:0 2px 8px #0005;";
        document.body.appendChild(launcher);

        var panel;
        launcher.addEventListener("click", function () {
            var opening = launcher.getAttribute("aria-expanded") === "false";
            if (!panel) panel = buildPanel();
            panel.container.style.display = opening ? "flex" : "none";
            launcher.setAttribute("aria-expanded", String(opening));
            launcher.setAttribute("aria-label", opening ? "收起 AI 答题面板" : "打开 AI 答题面板并扫描本页");
            if (opening) panel.scan();
        });
    }


    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
