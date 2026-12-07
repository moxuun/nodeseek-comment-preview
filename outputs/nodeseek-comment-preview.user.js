// ==UserScript==
// @name         nodeseek楼中楼预览
// @namespace    https://www.nodeseek.com/
// @version      0.5.113
// @author       moxuun
// @description  楼中楼、虚拟楼层流、原版评论布局、ANSI 代码块和标签页渲染、代码块复制、更窄灰色边缘、帖子回复、分页并发加载、图片灯箱和 V2Next 式预览刷新/滚动控制。
// @license      MIT
// @homepageURL  https://github.com/moxuun/nodeseek-comment-preview
// @supportURL   https://github.com/moxuun/nodeseek-comment-preview/issues
// @match        https://www.nodeseek.com/*
// @grant        GM_registerMenuCommand
// @run-at       document-start
// @noframes
// ==/UserScript==

(function() {
	"use strict";
	var PREFIX = "xns";
	var REQUEST_TIMEOUT = 8e3;
	var MAX_RESPONSE_BYTES = 2e6;
	var HTML_CACHE_TTL = 3e4;
	var HTML_CACHE_MAX_BYTES = 4e6;
	var HTML_CACHE_ITEM_MAX_BYTES = 512e3;
	var STYLE_ID = `${PREFIX}-style`;
	var DEFAULT_MODE = "thread";
	var SELECTORS = Object.freeze({
		commentContainer: ".comment-container",
		commentList: ".comment-container > ul.comments, .comment-container ul.comments",
		commentItem: ".content-item[id], li[id].content-item",
		postContent: "article.post-content, .post-content",
		postTitle: "h1.post-title, .post-title, h1"
	});
	var ANSI_FG_HEX = [
		"#111827",
		"#dc2626",
		"#16a34a",
		"#ca8a04",
		"#2563eb",
		"#c026d3",
		"#0891b2",
		"#f8fafc"
	];
	var ANSI_BG_HEX = [
		"#111827",
		"#ef4444",
		"#22c55e",
		"#facc15",
		"#3b82f6",
		"#d946ef",
		"#06b6d4",
		"#f8fafc"
	];
	var ANSI_BRIGHT_HEX = [
		"#6b7280",
		"#f87171",
		"#4ade80",
		"#fde047",
		"#60a5fa",
		"#f0abfc",
		"#67e8f9",
		"#fff"
	];
	var ANSI_COLORS = [
		"black",
		"red",
		"green",
		"yellow",
		"blue",
		"magenta",
		"cyan",
		"white"
	];
	var state = {
		post: null,
		modal: null,
		settingsPanel: null,
		lightbox: null,
		mode: DEFAULT_MODE
	};
	function createDomTools({ documentObj, windowObj, selectors, URLCtor }) {
		function safePositiveInt(value) {
			if (typeof value !== "string" && typeof value !== "number") return null;
			const text = String(value);
			if (!/^\d{1,15}$/.test(text)) return null;
			const number = Number(text);
			return Number.isSafeInteger(number) && number > 0 ? number : null;
		}
		function safeCount(value) {
			const number = Number(value);
			return Number.isSafeInteger(number) && number >= 0 ? number : null;
		}
		function qs(root, selector) {
			return root?.querySelector(selector) || null;
		}
		function qsa(root, selector) {
			return root ? Array.from(root.querySelectorAll(selector)) : [];
		}
		function createElement(tagName, className, text) {
			const element = documentObj.createElement(tagName);
			if (className) element.className = className;
			if (typeof text === "string") element.textContent = text;
			return element;
		}
		function clearElement(element) {
			while (element.firstChild) element.removeChild(element.firstChild);
		}
		function findCommentList(root = documentObj) {
			return qs(root, selectors.commentList);
		}
		function getCommentItems(root = documentObj) {
			const list = findCommentList(root);
			if (!list) return [];
			return Array.from(list.children).filter((item) => item.matches?.(selectors.commentItem));
		}
		function getFloor(item) {
			return safePositiveInt(item?.getAttribute("id") || "");
		}
		function getCommentId(item) {
			return safePositiveInt(item?.getAttribute("data-comment-id") || "");
		}
		function getAuthorName(item) {
			const profileName = qs(item, ":scope > .nsk-content-meta-info a.author-name, :scope > .nsk-content-meta-info a[href^=\"/space/\"], :scope > .nsk-content-meta-info a[href*=\"/space/\"]")?.textContent?.trim();
			if (profileName) return profileName.slice(0, 80);
			const avatarAlt = qs(item, ":scope > .nsk-content-meta-info img[alt]")?.getAttribute("alt")?.trim();
			return avatarAlt ? avatarAlt.slice(0, 80) : "该用户";
		}
		function getPostContent(item) {
			return qs(item, ":scope > article.post-content, :scope > .post-content") || qs(item, selectors.postContent);
		}
		const cachedOrigin = windowObj.location?.origin || "";
		const SIMPLE_ROOT_PATH_RE = /^\/(?!\/)[A-Za-z0-9\-._~!$&'()*+,;=:@/?#[\]%]+$/;
		function getSafeUrlAttribute(name, rawValue) {
			if (typeof rawValue !== "string" || rawValue.length > 4096) return null;
			if (name === "src" && rawValue.startsWith("data:image/")) return rawValue.length <= 262144 ? rawValue : null;
			if (cachedOrigin && rawValue.charCodeAt(0) === 47 && SIMPLE_ROOT_PATH_RE.test(rawValue) && !rawValue.includes("/.")) return cachedOrigin + rawValue;
			try {
				const url = new URLCtor(rawValue, windowObj.location.href);
				if (name === "href") return [
					"http:",
					"https:",
					"mailto:"
				].includes(url.protocol) ? url.href : null;
				return ["http:", "https:"].includes(url.protocol) ? url.href : null;
			} catch {
				return null;
			}
		}
		return Object.freeze({
			safePositiveInt,
			safeCount,
			qs,
			qsa,
			createElement,
			clearElement,
			findCommentList,
			getCommentItems,
			getFloor,
			getCommentId,
			getAuthorName,
			getPostContent,
			getSafeUrlAttribute
		});
	}
	var { safePositiveInt, safeCount, qs, qsa, createElement, clearElement, findCommentList, getCommentItems, getFloor, getCommentId, getAuthorName, getPostContent, getSafeUrlAttribute } = createDomTools({
		documentObj: document,
		windowObj: window,
		selectors: SELECTORS,
		URLCtor: URL
	});
	function createNodeSeekUrlService({ windowObj, URLCtor, safePositiveInt }) {
		function getPostInfo(rawUrl) {
			try {
				const url = new URLCtor(rawUrl, windowObj.location.href);
				if (url.origin !== windowObj.location.origin) return null;
				const match = /^\/post-(\d+)-(\d+)\/?$/.exec(url.pathname);
				if (!match) return null;
				const postId = safePositiveInt(match[1]);
				const page = safePositiveInt(match[2]);
				if (postId === null || page === null) return null;
				return {
					postId: String(postId),
					page
				};
			} catch {
				return null;
			}
		}
		function buildPostUrl(postId, page = 1, floor = null) {
			const normalizedPostId = safePositiveInt(postId);
			const normalizedPage = safePositiveInt(page);
			if (normalizedPostId === null || normalizedPage === null) return null;
			const url = new URLCtor(`/post-${normalizedPostId}-${normalizedPage}`, windowObj.location.origin);
			if (floor !== null && floor !== void 0 && /^\d{1,15}$/.test(String(floor))) {
				const normalizedFloor = Number(floor);
				if (Number.isSafeInteger(normalizedFloor)) url.hash = String(normalizedFloor);
			}
			return url;
		}
		function parseSameOriginUrl(rawUrl, base = windowObj.location.href) {
			if (typeof rawUrl !== "string" || rawUrl.length > 2048) return null;
			try {
				const url = new URLCtor(rawUrl, base);
				if (!["http:", "https:"].includes(url.protocol)) return null;
				if (url.origin !== windowObj.location.origin || url.username || url.password) return null;
				return url;
			} catch {
				return null;
			}
		}
		const isUrl = (value) => value instanceof URLCtor;
		function isAllowedPostRequest(url) {
			if (!isUrl(url)) return false;
			const info = getPostInfo(url.href);
			return Boolean(info && !url.search && !url.username && !url.password);
		}
		return Object.freeze({
			buildPostUrl,
			getPostInfo,
			parseSameOriginUrl,
			isAllowedPostRequest
		});
	}
	var { buildPostUrl, getPostInfo, parseSameOriginUrl, isAllowedPostRequest } = createNodeSeekUrlService({
		windowObj: window,
		URLCtor: URL,
		safePositiveInt
	});
	var pageInfo = getPostInfo(window.location.href);
	function createNodeSeekActionApi({ windowObj, navigatorObj, state, requestTimeout, parseSameOriginUrl, fetchFn, AbortControllerCtor }) {
		const allowedPaths = new Set([
			"/api/statistics/upvote",
			"/api/statistics/like",
			"/api/statistics/dislike",
			"/api/statistics/collection",
			"/api/content/new-comment",
			"/api/content/edit-comment",
			"/api/vote/voteforitem"
		]);
		async function dynamicSign(method, url, body) {
			const input = `${method}\n\n${url}\n\n${navigatorObj.userAgent || ""}\n\n${body || ""}`;
			try {
				const digest = await windowObj.crypto.subtle.digest("SHA-1", new TextEncoder().encode(input));
				return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
			} catch {
				throw new Error("请求签名失败：浏览器不支持 WebCrypto 或计算被拒绝");
			}
		}
		function randomCsrfToken() {
			const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
			const bytes = new Uint8Array(16);
			if (windowObj.crypto?.getRandomValues) windowObj.crypto.getRandomValues(bytes);
			else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
			let token = "";
			bytes.forEach((byte) => {
				token += alphabet[byte % 62];
			});
			return token;
		}
		function modalUrl() {
			return state.modal?.url ?? null;
		}
		async function postAction(apiPath, payload, options = {}) {
			const contextUrl = options.context?.url?.href || modalUrl()?.href || windowObj.location.href;
			const endpoint = parseSameOriginUrl(apiPath, contextUrl);
			if (!endpoint || !allowedPaths.has(endpoint.pathname)) throw new Error("操作地址不是 NodeSeek 同源接口");
			const controller = new AbortControllerCtor();
			let timedOut = false;
			const timer = windowObj.setTimeout(() => {
				timedOut = true;
				controller.abort();
			}, requestTimeout);
			const bodyText = JSON.stringify(payload);
			const requestHeaders = {
				Accept: "application/json, text/plain, */*",
				"Content-Type": "application/json",
				"X-Requested-With": "XMLHttpRequest",
				"csrf-token": randomCsrfToken(),
				...options.headers || {}
			};
			if (windowObj.crypto?.subtle) requestHeaders["x-dynamic-sign"] = await dynamicSign("POST", endpoint.href, bodyText);
			try {
				const response = await fetchFn(endpoint.href, {
					method: "POST",
					credentials: "same-origin",
					cache: "no-store",
					redirect: "error",
					referrer: contextUrl,
					referrerPolicy: "same-origin",
					headers: requestHeaders,
					body: bodyText,
					signal: controller.signal
				});
				const text = await response.text();
				let data = null;
				try {
					data = text ? JSON.parse(text) : null;
				} catch {}
				const contentType = (response.headers.get("content-type") || "").toLowerCase();
				const asText = (value) => typeof value === "string" ? value : "";
				const explicitFailure = data !== null && (data.success === false || data.ok === false || data.error === true || /fail|error|unauthor|denied/i.test(asText(data.status)) || /fail|error|unauthor|denied/i.test(asText(data.code)));
				if (!response.ok || explicitFailure || data === null && /text\/html|<html[\s>]|登录|禁止访问/i.test(`${contentType} ${text.slice(0, 500)}`)) {
					const message = asText(data?.message) || asText(data?.msg) || text.replace(/<[^>]+>/g, " ").trim().slice(0, 120);
					throw new Error(message || `HTTP ${response.status}`);
				}
				return data;
			} catch (error) {
				if (timedOut) {
					const timeoutError = new Error(`请求超时（超过 ${Math.round(requestTimeout / 1e3)} 秒），操作可能已经完成，请刷新确认`);
					timeoutError.name = "TimeoutError";
					throw timeoutError;
				}
				throw error;
			} finally {
				windowObj.clearTimeout(timer);
			}
		}
		return Object.freeze({
			dynamicSign,
			randomCsrfToken,
			postAction
		});
	}
	var xnsNodeSeekActionApi = createNodeSeekActionApi({
		windowObj: window,
		navigatorObj: navigator,
		state,
		requestTimeout: REQUEST_TIMEOUT,
		parseSameOriginUrl,
		fetchFn: window.fetch.bind(window),
		AbortControllerCtor: window.AbortController
	});
	var dynamicSign = (method, url, body) => xnsNodeSeekActionApi.dynamicSign(method, url, body);
	var postAction = (apiPath, payload, options) => xnsNodeSeekActionApi.postAction(apiPath, payload, options);
	function isRecord(value) {
		return Boolean(value) && typeof value === "object";
	}
	function normalizeState(data) {
		if (!isRecord(data)) return null;
		const postData = data.postData;
		const hasComments = isRecord(postData) && Array.isArray(postData.comments);
		if (data.user === void 0 && !hasComments) return null;
		return data;
	}
	function createSsrStateService({ documentObj, windowObj, qs }) {
		let liveState = null;
		const utf8Decoder = typeof TextDecoder === "function" ? new TextDecoder() : null;
		const fromBase64 = Uint8Array.fromBase64;
		function decodeBase64Utf8(encoded) {
			if (typeof fromBase64 === "function" && utf8Decoder) return utf8Decoder.decode(fromBase64(encoded));
			return decodeURIComponent(escape(atob(encoded)));
		}
		function extractSsrState(doc) {
			try {
				const encoded = qs(doc, "#temp-script[type=\"application/json\"]")?.textContent?.trim();
				if (!encoded) return null;
				return normalizeState(JSON.parse(decodeBase64Utf8(encoded)));
			} catch {
				return null;
			}
		}
		function readLiveState() {
			const runtime = normalizeState(windowObj.__config__);
			if (runtime) {
				liveState = runtime;
				return runtime;
			}
			const inline = extractSsrState(documentObj);
			if (inline) {
				liveState = inline;
				return inline;
			}
			return liveState;
		}
		function getDocState(root) {
			return root && root !== documentObj ? root.__xnsState || null : null;
		}
		function getSsrState(root) {
			if (!root) return null;
			const stored = root.__xnsState;
			if (stored) return stored;
			return root === documentObj ? readLiveState() : extractSsrState(root);
		}
		return Object.freeze({
			extractSsrState,
			getDocState,
			getSsrState
		});
	}
	var { extractSsrState, getDocState, getSsrState } = createSsrStateService({
		documentObj: document,
		windowObj: window,
		qs
	});
	function createHttpClient({ windowObj, fetchFn, AbortControllerCtor, DOMParserCtor, requestTimeout, maxResponseBytes, isAllowedPostRequest, parseSameOriginUrl, extractSsrState, cacheTtl, cacheMaxEntries, cacheMaxBytes, cacheItemMaxBytes }) {
		const htmlCache = new Map();
		let htmlCacheBytes = 0;
		const postCacheGenerations = new Map();
		function postCacheGeneration(postId) {
			return postCacheGenerations.get(postId) || 0;
		}
		function removeCacheEntry(key) {
			const entry = htmlCache.get(key);
			if (!entry) return;
			htmlCacheBytes -= entry.bytes;
			htmlCache.delete(key);
		}
		function postIdFromUrl(url) {
			return /^\/post-(\d+)-\d+(?:\/)?$/.exec(url.pathname)?.[1] || "";
		}
		function invalidatePostCache(url) {
			const postId = postIdFromUrl(url);
			if (!postId) {
				removeCacheEntry(url.href);
				return;
			}
			invalidatePostCacheForPost(postId);
		}
		function invalidatePostCacheForPost(postId) {
			const key = String(postId ?? "");
			if (!key) return;
			postCacheGenerations.set(key, postCacheGeneration(key) + 1);
			for (const [entryKey, entry] of htmlCache) if (entry.postId === key) removeCacheEntry(entryKey);
		}
		function readCachedHtml(url) {
			const entry = htmlCache.get(url.href);
			if (!entry) return null;
			if (Date.now() - entry.createdAt > cacheTtl) {
				removeCacheEntry(url.href);
				return null;
			}
			htmlCache.delete(url.href);
			htmlCache.set(url.href, entry);
			return {
				html: entry.html,
				url: parseSameOriginUrl(entry.url)
			};
		}
		function writeCachedHtml(url, html) {
			const bytes = html.length;
			if (bytes > cacheItemMaxBytes) return;
			removeCacheEntry(url.href);
			while (htmlCache.size >= cacheMaxEntries || htmlCacheBytes + bytes > cacheMaxBytes) {
				const oldest = htmlCache.keys().next().value;
				if (oldest === void 0) break;
				removeCacheEntry(oldest);
			}
			htmlCache.set(url.href, {
				html,
				url: url.href,
				postId: postIdFromUrl(url),
				createdAt: Date.now(),
				bytes
			});
			htmlCacheBytes += bytes;
		}
		function getRetryDelay(response, fallback) {
			const value = response.headers?.get?.("retry-after")?.trim() || "";
			if (!value) return fallback;
			const seconds = Number(value);
			if (Number.isFinite(seconds) && seconds >= 0) return Math.min(1e4, seconds * 1e3);
			const timestamp = Date.parse(value);
			if (!Number.isNaN(timestamp)) return Math.min(1e4, Math.max(0, timestamp - Date.now()));
			return fallback;
		}
		function isCloudflareChallenge(response) {
			return response.headers?.get?.("cf-mitigated")?.trim().toLowerCase() === "challenge";
		}
		function createHttpError(message, code, status) {
			const error = new Error(message);
			error.code = code;
			if (Number.isFinite(status)) error.status = status;
			return error;
		}
		function abortError() {
			const error = new Error("请求已取消");
			error.name = "AbortError";
			return error;
		}
		function createTimeoutError() {
			const error = new Error(`请求超时（超过 ${Math.round(requestTimeout / 1e3)} 秒）`);
			error.name = "TimeoutError";
			return error;
		}
		function wait(delay, signal) {
			if (signal?.aborted) return Promise.reject(abortError());
			return new Promise((resolve, reject) => {
				const timer = windowObj.setTimeout(() => {
					signal?.removeEventListener("abort", cancel);
					resolve();
				}, delay);
				const cancel = () => {
					windowObj.clearTimeout(timer);
					signal?.removeEventListener("abort", cancel);
					reject(abortError());
				};
				signal?.addEventListener("abort", cancel, { once: true });
			});
		}
		function throwIfAborted(signal) {
			if (signal?.aborted) throw abortError();
		}
		async function fetchHtml(url, options = {}) {
			if (!url || !isAllowedPostRequest(url)) throw new Error("只允许读取同一站点的帖子页面");
			const noStore = options.noStore === true;
			const allowCache = options.allowCache === true && !noStore;
			const cachePostId = postIdFromUrl(url);
			const cacheGeneration = postCacheGeneration(cachePostId);
			if (noStore) invalidatePostCache(url);
			if (allowCache) {
				const cached = readCachedHtml(url);
				if (cached) return cached;
			}
			for (let attempt = 1; attempt <= 3; attempt += 1) {
				throwIfAborted(options.signal);
				if (typeof options.beforeRequest === "function") await options.beforeRequest();
				throwIfAborted(options.signal);
				const controller = new AbortControllerCtor();
				const abortExternal = () => controller.abort();
				options.signal?.addEventListener("abort", abortExternal, { once: true });
				let timedOut = false;
				const timer = windowObj.setTimeout(() => {
					timedOut = true;
					controller.abort();
				}, requestTimeout);
				try {
					const response = await fetchFn(url.href, {
						method: "GET",
						credentials: "same-origin",
						cache: noStore ? "no-store" : "default",
						redirect: "error",
						referrerPolicy: "same-origin",
						headers: { Accept: "text/html,application/xhtml+xml" },
						signal: controller.signal
					});
					if (typeof options.onResponse === "function") options.onResponse(response.status);
					if (isCloudflareChallenge(response)) throw createHttpError("NodeSeek 的 Cloudflare 验证拦截了此分页，请完成验证后再点重试", "CLOUDFLARE_CHALLENGE", response.status);
					if (response.status === 429 || response.status >= 500) {
						if (attempt < 3) {
							await wait(getRetryDelay(response, 600 * attempt), options.signal);
							continue;
						}
						throw new Error(`HTTP ${response.status}`);
					}
					if (!response.ok) throw createHttpError(`HTTP ${response.status}`, "HTTP_DETERMINISTIC", response.status);
					const responseUrl = parseSameOriginUrl(response.url);
					const contentType = (response.headers.get("content-type") || "").toLowerCase();
					const contentLength = Number(response.headers.get("content-length") || 0);
					if (!responseUrl || !isAllowedPostRequest(responseUrl) || !contentType.includes("text/html")) throw new Error("响应不是同站帖子页面");
					if (Number.isFinite(contentLength) && contentLength > maxResponseBytes) throw new Error("响应过大");
					const html = await response.text();
					if (!html || html.length > maxResponseBytes) throw new Error("响应过大或为空");
					if (allowCache && postCacheGeneration(cachePostId) === cacheGeneration) writeCachedHtml(responseUrl, html);
					return {
						html,
						url: responseUrl
					};
				} catch (error) {
					let failure = error;
					if (failure.code === "CLOUDFLARE_CHALLENGE" || failure.code === "HTTP_DETERMINISTIC") throw failure;
					if (options.signal?.aborted) throw failure;
					if (timedOut && failure.name === "AbortError") failure = createTimeoutError();
					if (attempt < 3 && failure.name !== "AbortError") {
						await wait(600 * attempt, options.signal);
						continue;
					}
					throw failure;
				} finally {
					windowObj.clearTimeout(timer);
					options.signal?.removeEventListener("abort", abortExternal);
				}
			}
			throw new Error("抓取失败");
		}
		let sharedParser = null;
		function parseHtml(html) {
			if (!sharedParser) sharedParser = new DOMParserCtor();
			const doc = sharedParser.parseFromString(html, "text/html");
			doc.__xnsState = extractSsrState(doc);
			return doc;
		}
		return Object.freeze({
			fetchHtml,
			invalidatePostCacheForPost,
			parseHtml
		});
	}
	function isAbortError(error) {
		return error?.name === "AbortError";
	}
	var xnsHttpClient = createHttpClient({
		windowObj: window,
		fetchFn: window.fetch.bind(window),
		AbortControllerCtor: window.AbortController,
		DOMParserCtor: window.DOMParser,
		requestTimeout: REQUEST_TIMEOUT,
		maxResponseBytes: MAX_RESPONSE_BYTES,
		cacheTtl: HTML_CACHE_TTL,
		cacheMaxEntries: 64,
		cacheMaxBytes: HTML_CACHE_MAX_BYTES,
		cacheItemMaxBytes: HTML_CACHE_ITEM_MAX_BYTES,
		isAllowedPostRequest,
		parseSameOriginUrl,
		extractSsrState
	});
	var fetchHtml = (url, options) => xnsHttpClient.fetchHtml(url, options);
	var invalidatePostCacheForPost = (postId) => xnsHttpClient.invalidatePostCacheForPost(postId);
	var parseHtml = (html) => xnsHttpClient.parseHtml(html);
	function isInteractionAction(action) {
		return action === "like" || action === "chicken" || action === "dislike" || action === "favorite";
	}
	function createCommentActions({ windowObj, documentObj, state, pageInfo, qs, qsa, createElement, getPostInfo, buildPostUrl, parseSameOriginUrl, safeCount, safePositiveInt, getFloor, getCommentId, getAuthorName, getPostContent, findCommentList, postAction }) {
		const PREVIEW_ACTIONS = [
			[
				"like",
				"点赞",
				"♡",
				true
			],
			[
				"chicken",
				"加鸡腿",
				"🍗",
				true
			],
			[
				"dislike",
				"反对",
				"♧",
				true
			],
			[
				"favorite",
				"收藏",
				"☆",
				true
			],
			[
				"quote",
				"引用",
				"❝",
				false
			],
			[
				"reply",
				"回复",
				"↩",
				false
			]
		];
		const ACTION_LABELS = {
			like: "点赞",
			chicken: "加鸡腿",
			dislike: "反对",
			favorite: "收藏",
			quote: "引用",
			reply: "回复"
		};
		const ACTION_BITS = {
			like: 1,
			chicken: 2,
			dislike: 4,
			favorite: 8,
			quote: 16,
			reply: 32
		};
		const DIRECT_ACTION_MAP = {
			like: "like",
			upvote: "like",
			chicken: "chicken",
			freelike: "chicken",
			dislike: "dislike",
			downvote: "dislike",
			favorite: "favorite",
			favourite: "favorite",
			collection: "favorite",
			quote: "quote",
			reply: "reply"
		};
		const ACTION_FLAGS = {
			like: "liked",
			chicken: "chickened",
			dislike: "disliked",
			favorite: "collected"
		};
		const ACTION_COUNTS = {
			like: "like",
			chicken: "chicken",
			dislike: "dislike",
			favorite: "favorite"
		};
		const interactionStates = new Map();
		function getInteractionKey(action, comment, knownCommentId) {
			if (action === "favorite") {
				const modal = state.modal;
				const postId = safePositiveInt(comment?.getAttribute?.("data-xns-post-id") || "") || safePositiveInt(modal?.postId || "") || safePositiveInt(pageInfo?.postId || "");
				return postId === null ? null : `post:${postId}`;
			}
			const commentId = knownCommentId !== void 0 ? knownCommentId : comment ? getCommentId(comment) : null;
			return commentId === null ? null : `comment:${commentId}:${action}`;
		}
		function getInteractionState(action, comment, counts = null, knownCommentId) {
			const key = getInteractionKey(action, comment, knownCommentId);
			if (!key) return null;
			let entry = interactionStates.get(key);
			if (!entry) {
				entry = {
					done: Boolean(counts?.[ACTION_FLAGS[action]]),
					count: safeCount(counts ? counts[ACTION_COUNTS[action]] : null)
				};
				interactionStates.set(key, entry);
			}
			return entry;
		}
		function updateInteractionState(action, comment, patch = {}) {
			const entry = getInteractionState(action, comment);
			if (!entry) return null;
			if (typeof patch.done === "boolean") entry.done = patch.done;
			const nextCount = safeCount(patch.count);
			if (nextCount !== null) entry.count = nextCount;
			return entry;
		}
		function findMenuCountElement(menuItem) {
			let numericSpan = null;
			for (let child = menuItem.firstElementChild; child; child = child.nextElementSibling) {
				if (child.classList.contains("xns-action-count")) return child;
				if (!numericSpan && child.localName === "span" && /^\d+$/.test((child.textContent || "").trim())) numericSpan = child;
			}
			return numericSpan;
		}
		function applyInteractionState(menuItem, entry) {
			if (Boolean(entry?.done)) menuItem.classList.add("xns-action-done");
			else if (menuItem.classList.contains("xns-action-done")) menuItem.classList.remove("xns-action-done");
			const count = entry && typeof entry.count === "number" && Number.isFinite(entry.count) && entry.count >= 0 ? entry.count : null;
			if (count === null) return;
			const countNode = findMenuCountElement(menuItem);
			if (countNode) countNode.textContent = String(count);
		}
		function getDirectCommentMenu(comment) {
			if (!comment) return null;
			for (let child = comment.firstElementChild; child; child = child.nextElementSibling) if (child.classList.contains("comment-menu") || child.classList.contains("comment-actions")) return child;
			return null;
		}
		function getMenuActionKey(menuItem) {
			if (!menuItem) return "";
			const node = menuItem;
			const xnsAction = node.dataset?.xnsAction;
			if (xnsAction) {
				const hit = DIRECT_ACTION_MAP[xnsAction];
				if (hit) return hit;
			}
			const rawAction = node.dataset?.action;
			if (rawAction) {
				const hit = DIRECT_ACTION_MAP[rawAction] || DIRECT_ACTION_MAP[rawAction.toLowerCase()];
				if (hit) return hit;
			}
			const rawType = node.dataset?.type;
			if (rawType) {
				const hit = DIRECT_ACTION_MAP[rawType] || DIRECT_ACTION_MAP[rawType.toLowerCase()];
				if (hit) return hit;
			}
			const values = [
				rawAction,
				rawType,
				menuItem.getAttribute?.("title"),
				menuItem.getAttribute?.("aria-label"),
				menuItem.textContent
			].filter(Boolean).join(" ").toLowerCase();
			if (/\b(like|upvote)\b|点赞/.test(values)) return "like";
			if (/\b(chicken|freelike)\b|鸡腿|投喂/.test(values)) return "chicken";
			if (/\b(dislike|downvote)\b|反对|踩/.test(values)) return "dislike";
			if (/\b(favorite|favourite|collection)\b|收藏/.test(values)) return "favorite";
			if (/\bquote\b|引用/.test(values)) return "quote";
			if (/\breply\b|回复/.test(values)) return "reply";
			return "";
		}
		function createPreviewMenuItem([key, label, icon, withCount]) {
			const item = createElement("span", "menu-item xns-preview-menu-item");
			item.dataset.xnsAction = key;
			item.title = label;
			item.setAttribute("role", "button");
			item.tabIndex = 0;
			const iconNode = createElement("span", "xns-action-icon", icon);
			iconNode.setAttribute("aria-hidden", "true");
			item.appendChild(iconNode);
			if (withCount) item.appendChild(createElement("span", "xns-action-count", "0"));
			item.appendChild(createElement("span", "xns-action-label", label));
			item.setAttribute("aria-label", label);
			return item;
		}
		function createPreviewMenu(includeFavorite = true) {
			const menu = createElement("div", "comment-menu xns-preview-menu");
			for (let i = 0; i < PREVIEW_ACTIONS.length; i += 1) {
				const action = PREVIEW_ACTIONS[i];
				if (!includeFavorite && action[0] === "favorite") continue;
				menu.appendChild(createPreviewMenuItem(action));
			}
			return menu;
		}
		function ensurePreviewMenu(comment, options = {}) {
			const includeFavorite = options.includeFavorite !== false;
			let menu = getDirectCommentMenu(comment);
			if (!menu) {
				menu = createPreviewMenu(includeFavorite);
				comment.appendChild(menu);
			}
			menu.classList.add("comment-menu", "xns-preview-menu");
			const items = [];
			const actions = [];
			let existingMask = 0;
			for (let child = menu.firstElementChild; child; child = child.nextElementSibling) {
				if (!child.classList.contains("menu-item")) continue;
				const item = child;
				const action = getMenuActionKey(item);
				if (!includeFavorite && action === "favorite") {
					item.dataset.xnsMenuHidden = "true";
					continue;
				}
				if (action) existingMask |= ACTION_BITS[action];
				items.push(item);
				actions.push(action);
			}
			const targetMask = includeFavorite ? 63 : 63 ^ ACTION_BITS.favorite;
			if ((existingMask & targetMask) !== targetMask) for (let i = 0; i < PREVIEW_ACTIONS.length; i += 1) {
				const def = PREVIEW_ACTIONS[i];
				const key = def[0];
				if (!includeFavorite && key === "favorite") continue;
				if (existingMask & ACTION_BITS[key]) continue;
				const item = createPreviewMenuItem(def);
				menu.appendChild(item);
				items.push(item);
				actions.push(key);
			}
			const counts = options.counts || null;
			const commentId = getCommentId(comment);
			for (let i = 0; i < items.length; i += 1) {
				const item = items[i];
				const action = actions[i];
				if (action) {
					if (item.dataset.xnsAction !== action) item.dataset.xnsAction = action;
					if (!item.hasAttribute("aria-label")) item.setAttribute("aria-label", ACTION_LABELS[action]);
				}
				if (!item.hasAttribute("role")) item.setAttribute("role", "button");
				if (!item.hasAttribute("tabindex")) item.tabIndex = 0;
				if (action && isInteractionAction(action)) applyInteractionState(item, getInteractionState(action, comment, counts, commentId));
			}
			return menu;
		}
		function getDisplayFloor(comment) {
			if ((comment?.getAttribute("data-xns-floor") || comment?.getAttribute("id") || "") === "0") return 0;
			return getFloor(comment);
		}
		function getActionTargetId(comment) {
			const modal = state.modal;
			const commentId = getCommentId(comment);
			if (commentId !== null) return commentId;
			if (comment?.getAttribute("data-xns-target-type") === "post") return safePositiveInt(comment.getAttribute("data-xns-post-id") || "") || safePositiveInt(modal?.postId || "");
			return null;
		}
		function getPageActionContext() {
			return {
				modal: null,
				postId: (pageInfo || getPostInfo(windowObj.location.href))?.postId || "",
				url: parseSameOriginUrl(windowObj.location.href)
			};
		}
		function getActionContext(menuItem) {
			const modal = menuItem?.closest?.(".xns-overlay") ? state.modal : null;
			if (modal) return {
				modal,
				postId: modal.postId,
				url: modal.url
			};
			return getPageActionContext();
		}
		function setActionState(menuItem, text, failed = false) {
			menuItem.classList.toggle("xns-action-failed", failed);
			let stateNode = qs(menuItem, ":scope > .xns-action-state");
			if (!stateNode) {
				stateNode = createElement("span", "xns-action-state");
				menuItem.appendChild(stateNode);
			}
			stateNode.textContent = text;
		}
		function getPreviewCommentText(comment) {
			const content = getPostContent(comment);
			if (!content) return "";
			const copy = content.cloneNode(true);
			qsa(copy, ".xns-remote-floor-link, .floor-link-wrapper").forEach((node) => node.remove());
			return (copy.innerText || copy.textContent || "").trim().slice(0, 12e3);
		}
		function getPreviewSourceUrl(comment, context = null) {
			const modal = state.modal;
			const contextUrl = context?.url?.href || modal?.url?.href || windowObj.location.href;
			if (!comment) return contextUrl;
			const contextInfo = getPostInfo(contextUrl);
			const modalInfo = context?.postId ? {
				postId: String(context.postId),
				page: contextInfo?.page || 1
			} : contextInfo || (modal?.postId ? {
				postId: modal.postId,
				page: 1
			} : null);
			if (!modalInfo) return contextUrl;
			const page = safePositiveInt(comment?.getAttribute("data-xns-source-page")) || modalInfo.page;
			const floor = getDisplayFloor(comment);
			return buildPostUrl(modalInfo.postId, page, floor)?.href || contextUrl;
		}
		function getDirectComposer(comment) {
			return Array.from(comment?.children || []).find((child) => child.matches?.(":scope.xns-preview-composer")) || null;
		}
		function openPreviewEditor(comment, record, context = null) {
			if (!comment || !record) return;
			const commentId = getCommentId(comment);
			if (commentId === null) return;
			const actionContext = context || {
				modal: state.modal,
				postId: pageInfo?.postId || "",
				url: state.modal?.url
			};
			getDirectComposer(comment)?.remove();
			const composer = createElement("section", "xns-preview-composer xns-preview-editor");
			composer.appendChild(createElement("h3", "xns-preview-composer-title", `编辑 #${getDisplayFloor(comment)} · ${getAuthorName(comment)}`));
			const textarea = documentObj.createElement("textarea");
			textarea.setAttribute("aria-label", "编辑评论内容");
			textarea.value = typeof record.markdown === "string" ? record.markdown : "";
			composer.appendChild(textarea);
			const actions = createElement("div", "xns-preview-composer-actions");
			const submit = createElement("button", "", "保存修改");
			submit.type = "button";
			const cancel = createElement("button", "", "取消");
			cancel.type = "button";
			const status = createElement("span", "xns-preview-composer-status");
			actions.append(submit, cancel, status);
			composer.appendChild(actions);
			const menu = qs(comment, ":scope > .xns-preview-menu") || getDirectCommentMenu(comment);
			if (menu) menu.insertAdjacentElement("afterend", composer);
			else comment.appendChild(composer);
			textarea.focus();
			composer.scrollIntoView({
				behavior: "smooth",
				block: "nearest"
			});
			cancel.addEventListener("click", () => composer.remove());
			submit.addEventListener("click", async () => {
				const content = textarea.value.trim();
				if (!content) {
					status.textContent = "请输入内容。";
					textarea.focus();
					return;
				}
				if (content === (record.markdown || "").trim()) {
					status.textContent = "内容没有变化。";
					return;
				}
				submit.disabled = true;
				status.textContent = "正在保存…";
				try {
					await postAction("/api/content/edit-comment", {
						content,
						commentId
					}, { context: actionContext });
					record.markdown = content;
					status.textContent = "已保存，正在刷新…";
					textarea.readOnly = true;
					submit.remove();
					if (actionContext.modal && state.modal === actionContext.modal) actionContext.modal.refresh?.();
					else composer.remove();
				} catch (error) {
					if (!isAbortError(error)) status.textContent = `保存失败：${error.message || "网络错误"}`;
					submit.disabled = false;
				}
			});
		}
		function openPreviewComposer(action, comment, context = null) {
			const modal = context?.modal || state.modal || null;
			const actionContext = context || {
				modal,
				postId: modal?.postId || pageInfo?.postId || "",
				url: modal?.url || parseSameOriginUrl(windowObj.location.href)
			};
			const isPostReply = !comment || action === "post-reply";
			const host = isPostReply ? modal?.composerHost || modal?.body || findCommentList() : comment || findCommentList();
			if (!host) return;
			const post = state.post;
			(isPostReply ? modal?.composer || post?.composer : getDirectComposer(comment))?.remove();
			const floor = isPostReply ? null : getDisplayFloor(comment);
			const author = isPostReply ? "" : getAuthorName(comment);
			const isReply = action === "reply" && !isPostReply;
			const composer = createElement("section", "xns-preview-composer");
			const floorLabel = floor === null ? "" : floor;
			const composerTitle = isPostReply ? "回复帖子" : `${isReply ? "回复" : "引用"} #${floorLabel} · ${author}`;
			composer.appendChild(createElement("h3", "xns-preview-composer-title", composerTitle));
			const textarea = documentObj.createElement("textarea");
			textarea.setAttribute("aria-label", isPostReply || isReply ? "回复内容" : "引用内容");
			const sourceUrl = isPostReply ? actionContext.url?.href || windowObj.location.href : getPreviewSourceUrl(comment, actionContext);
			if (isPostReply) {
				textarea.placeholder = "输入对帖子的回复内容…";
				textarea.value = "";
			} else {
				const replyToken = `@${author} [#${floorLabel}](${sourceUrl})`;
				const quoted = getPreviewCommentText(comment).split(/\r?\n/).slice(0, 80).map((line) => `> ${line}`).join("\n");
				textarea.value = isReply ? `${replyToken} ` : `> ${replyToken}\n${quoted}\n\n`;
			}
			composer.appendChild(textarea);
			const actions = createElement("div", "xns-preview-composer-actions");
			const submit = createElement("button", "", "发送回复");
			submit.type = "button";
			const original = createElement("a", "", "打开原帖回复");
			original.href = getPreviewSourceUrl(comment, actionContext);
			original.target = "_blank";
			original.rel = "noopener noreferrer";
			const cancel = createElement("button", "", "取消");
			cancel.type = "button";
			const status = createElement("span", "xns-preview-composer-status");
			actions.append(submit, original, cancel, status);
			composer.appendChild(actions);
			if (isPostReply && modal?.composerHost) {
				modal.composerHost.hidden = false;
				modal.composerHost.classList.add("is-open");
				modal.composerHost.appendChild(composer);
				modal.composer = composer;
			} else {
				const menu = qs(comment, ".xns-preview-menu");
				if (menu) menu.insertAdjacentElement("afterend", composer);
				else host.appendChild(composer);
				const postHandle = state.post;
				if (isPostReply && postHandle) postHandle.composer = composer;
			}
			textarea.focus();
			if (!isPostReply || !modal?.composerHost) composer.scrollIntoView({
				behavior: "smooth",
				block: "nearest"
			});
			cancel.addEventListener("click", () => {
				composer.remove();
				if (modal?.composer === composer) {
					modal.composer = null;
					modal.composerHost?.classList.remove("is-open");
					if (modal.composerHost) modal.composerHost.hidden = true;
				}
				const postHandle = state.post;
				if (!modal && postHandle?.composer === composer) postHandle.composer = null;
			});
			submit.addEventListener("click", async () => {
				const content = textarea.value.trim();
				if (!content) {
					status.textContent = "请输入内容。";
					textarea.focus();
					return;
				}
				submit.disabled = true;
				status.textContent = "正在发送…";
				try {
					await postAction("/api/content/new-comment", {
						content,
						mode: "new-comment",
						postId: Number(actionContext.postId)
					}, { context: actionContext });
					status.textContent = "回复已发送，正在更新楼中楼…";
					textarea.readOnly = true;
					submit.remove();
					if (actionContext.modal && state.modal === actionContext.modal) {
						const postModal = actionContext.modal;
						if (postModal.composer === composer) {
							postModal.composer = null;
							postModal.composerHost?.classList.remove("is-open");
							if (postModal.composerHost) postModal.composerHost.hidden = true;
						}
						composer.remove();
						postModal?.syncReply?.();
					} else if (state.post) {
						const postHandle = state.post;
						if (postHandle?.composer === composer) postHandle.composer = null;
						composer.remove();
						await postHandle.reloadPages?.({ refreshCurrentPage: true });
					}
				} catch (error) {
					if (!isAbortError(error)) status.textContent = `发送失败：${error.message || "网络错误"}`;
					submit.disabled = false;
				}
			});
		}
		async function runPreviewAction(action, menuItem, comment, context = null) {
			const actionContext = context || getActionContext(menuItem);
			if (action === "quote" || action === "reply") {
				openPreviewComposer(action, comment, actionContext);
				return;
			}
			const postId = safePositiveInt(actionContext?.postId || "");
			const targetId = getActionTargetId(comment);
			if (action !== "favorite" && targetId === null || action === "favorite" && postId === null) {
				setActionState(menuItem, action === "favorite" ? "缺少帖子ID" : "缺少目标ID", true);
				return;
			}
			const stateEntry = getInteractionState(action, comment);
			if (action !== "favorite" && stateEntry?.done) {
				setActionState(menuItem, "已操作");
				return;
			}
			if (menuItem.classList.contains("xns-action-pending")) return;
			if (action === "chicken" && !windowObj.confirm("确认给这条评论加鸡腿？NodeSeek 可能会消耗鸡腿。")) return;
			if (action === "dislike" && !windowObj.confirm("确认反对这条评论？NodeSeek 可能会消耗两个鸡腿。")) return;
			const isFavoriteRemoval = action === "favorite" && Boolean(stateEntry?.done);
			menuItem.classList.add("xns-action-pending");
			menuItem.classList.remove("xns-action-failed");
			setActionState(menuItem, "处理中…");
			try {
				let response = null;
				if (action === "like") response = await postAction("/api/statistics/upvote", {
					commentId: targetId,
					action: "add"
				}, { context: actionContext });
				else if (action === "chicken") response = await postAction("/api/statistics/like", {
					commentId: targetId,
					action: "add"
				}, { context: actionContext });
				else if (action === "dislike") response = await postAction("/api/statistics/dislike", {
					commentId: targetId,
					action: "add"
				}, { context: actionContext });
				else if (action === "favorite") response = await postAction("/api/statistics/collection", {
					postId,
					action: isFavoriteRemoval ? "remove" : "add"
				}, { context: actionContext });
				if (postId) invalidatePostCacheForPost(postId);
				const payload = response;
				const previousCount = stateEntry?.count ?? null;
				const fallbackCount = Number.isFinite(previousCount) && previousCount !== null ? previousCount + (isFavoriteRemoval ? -1 : 1) : null;
				const responseCount = safeCount(action === "favorite" ? payload?.postCollectionCount : payload?.current);
				updateInteractionState(action, comment, {
					done: !isFavoriteRemoval,
					count: responseCount === null ? fallbackCount : responseCount
				});
				applyInteractionState(menuItem, getInteractionState(action, comment));
				setActionState(menuItem, "✓");
				windowObj.setTimeout(() => {
					if (menuItem.isConnected && !menuItem.classList.contains("xns-action-failed")) qs(menuItem, ":scope > .xns-action-state")?.remove();
				}, 1800);
			} catch (error) {
				if (!isAbortError(error)) setActionState(menuItem, `失败：${error.message || "操作未完成"}`, true);
			} finally {
				menuItem.classList.remove("xns-action-pending");
			}
		}
		return Object.freeze({
			getDirectCommentMenu,
			getMenuActionKey,
			ensurePreviewMenu,
			getActionContext,
			openPreviewComposer,
			openPreviewEditor,
			runPreviewAction
		});
	}
	var xnsCommentActions = createCommentActions({
		windowObj: window,
		documentObj: document,
		state,
		pageInfo,
		qs,
		qsa,
		createElement,
		getPostInfo,
		buildPostUrl,
		parseSameOriginUrl,
		safeCount,
		safePositiveInt,
		getFloor,
		getCommentId,
		getAuthorName,
		getPostContent,
		findCommentList,
		postAction
	});
	function getDirectCommentMenu(comment) {
		return xnsCommentActions.getDirectCommentMenu(comment);
	}
	function getMenuActionKey(menuItem) {
		return xnsCommentActions.getMenuActionKey(menuItem);
	}
	function ensurePreviewMenu(comment, options = {}) {
		return xnsCommentActions.ensurePreviewMenu(comment, options);
	}
	function getActionContext(menuItem) {
		return xnsCommentActions.getActionContext(menuItem);
	}
	function openPreviewComposer(action, comment, context) {
		return xnsCommentActions.openPreviewComposer(action, comment, context);
	}
	function openPreviewEditor(comment, record, context) {
		return xnsCommentActions.openPreviewEditor(comment, record, context);
	}
	function runPreviewAction(action, menuItem, comment, context) {
		return xnsCommentActions.runPreviewAction(action, menuItem, comment, context);
	}
	function createPreviewLightbox({ documentObj, state, qsa, createElement, getSafeUrlAttribute }) {
		function getPreviewImageSource(image) {
			const link = image?.closest("a[href]");
			const candidates = [
				image?.currentSrc,
				image?.getAttribute("src"),
				image?.getAttribute("data-src"),
				image?.getAttribute("data-original"),
				link?.getAttribute("href")
			];
			for (const candidate of candidates) {
				const safe = getSafeUrlAttribute("src", candidate);
				if (safe) return safe;
			}
			return null;
		}
		function closeImageLightbox() {
			const lightbox = state.lightbox;
			if (!lightbox) return;
			lightbox.cleanup?.();
			lightbox.overlay?.remove();
			state.lightbox = null;
		}
		function openImageLightbox(image) {
			const source = getPreviewImageSource(image);
			if (!source) return;
			closeImageLightbox();
			const overlay = createElement("div", "xns-lightbox");
			overlay.tabIndex = -1;
			overlay.setAttribute("role", "dialog");
			overlay.setAttribute("aria-modal", "true");
			overlay.setAttribute("aria-label", "图片预览");
			const stage = createElement("div", "xns-lightbox-stage");
			const preview = documentObj.createElement("img");
			preview.className = "xns-lightbox-image";
			preview.src = source;
			preview.alt = image.getAttribute("alt") || "图片预览";
			preview.setAttribute("referrerpolicy", "origin");
			preview.setAttribute("draggable", "false");
			const close = createElement("button", "xns-lightbox-close", "×");
			close.type = "button";
			close.setAttribute("aria-label", "关闭图片预览");
			const original = createElement("a", "xns-lightbox-open", "打开原图");
			original.href = source;
			original.target = "_blank";
			original.rel = "noopener noreferrer";
			stage.appendChild(preview);
			overlay.append(stage, close, original);
			let scale = 1;
			let offsetX = 0;
			let offsetY = 0;
			let dragging = false;
			let pointerId = null;
			let startX = 0;
			let startY = 0;
			let startOffsetX = 0;
			let startOffsetY = 0;
			const render = () => {
				preview.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0) scale(${scale})`;
			};
			const onWheel = (event) => {
				event.preventDefault();
				scale = Math.min(4, Math.max(.5, scale * (event.deltaY < 0 ? 1.12 : .89)));
				if (scale <= 1) {
					scale = 1;
					offsetX = 0;
					offsetY = 0;
				}
				render();
			};
			const onPointerDown = (event) => {
				if (event.button !== 0) return;
				dragging = true;
				pointerId = event.pointerId;
				startX = event.clientX;
				startY = event.clientY;
				startOffsetX = offsetX;
				startOffsetY = offsetY;
				stage.classList.add("xns-dragging");
				stage.setPointerCapture?.(event.pointerId);
				event.preventDefault();
			};
			const onPointerMove = (event) => {
				if (!dragging || event.pointerId !== pointerId) return;
				offsetX = startOffsetX + event.clientX - startX;
				offsetY = startOffsetY + event.clientY - startY;
				render();
			};
			const onPointerUp = (event) => {
				if (event.pointerId !== pointerId) return;
				dragging = false;
				pointerId = null;
				stage.classList.remove("xns-dragging");
				stage.releasePointerCapture?.(event.pointerId);
			};
			const cleanup = () => {
				stage.removeEventListener("wheel", onWheel);
				stage.removeEventListener("pointerdown", onPointerDown);
				stage.removeEventListener("pointermove", onPointerMove);
				stage.removeEventListener("pointerup", onPointerUp);
				stage.removeEventListener("pointercancel", onPointerUp);
			};
			stage.addEventListener("wheel", onWheel, { passive: false });
			stage.addEventListener("pointerdown", onPointerDown);
			stage.addEventListener("pointermove", onPointerMove);
			stage.addEventListener("pointerup", onPointerUp);
			stage.addEventListener("pointercancel", onPointerUp);
			stage.addEventListener("click", (event) => {
				if (event.target === stage) closeImageLightbox();
			});
			preview.addEventListener("click", (event) => event.stopPropagation());
			close.addEventListener("click", closeImageLightbox);
			overlay.addEventListener("click", (event) => {
				if (event.target === overlay) closeImageLightbox();
			});
			documentObj.body.appendChild(overlay);
			state.lightbox = {
				overlay,
				cleanup
			};
			render();
			overlay.focus();
		}
		function installPreviewImageFallback(root, options = {}) {
			if (!root) return;
			const isImgRoot = root.localName === "img";
			const rawImages = root.getElementsByTagName("img");
			if (!isImgRoot && rawImages.length === 0) return;
			const isPreviewRoot = Boolean(root.classList.contains("xns-preview-content") || root.closest(".xns-preview-content"));
			const owner = root.classList.contains("content-item") ? root : null;
			const images = [];
			if (isImgRoot && isPreviewRoot) images.push(root);
			for (let i = 0; i < rawImages.length; i += 1) {
				const img = rawImages[i];
				if (!isPreviewRoot && !img.closest(".xns-preview-content")) continue;
				images.push(img);
			}
			for (let i = 0; i < images.length; i += 1) {
				const image = images[i];
				if (owner && image.closest(".content-item") !== owner) continue;
				if (options.skipRemote && (image.hasAttribute("data-xns-remote") || image.closest("[data-xns-remote]"))) continue;
				const deferredSource = image.getAttribute("data-xns-deferred-src");
				if (deferredSource) {
					if (!image.getAttribute("src")) image.setAttribute("src", deferredSource);
					image.removeAttribute("data-xns-deferred-src");
				}
				if (image.dataset.xnsImageBound === "true") continue;
				image.dataset.xnsImageBound = "true";
				image.setAttribute("tabindex", "0");
				image.setAttribute("role", "button");
				image.setAttribute("title", "点击放大图片");
				const open = (event) => {
					event.preventDefault();
					event.stopPropagation();
					openImageLightbox(image);
				};
				image.addEventListener("click", open);
				image.addEventListener("keydown", (event) => {
					if (event.key === "Enter" || event.key === " ") open(event);
				});
				image.addEventListener("error", () => {
					if (image.nextElementSibling?.matches(".xns-image-error")) return;
					const message = createElement("span", "xns-image-error", "图片加载失败：图片站拒绝了当前嵌入来源。仍可点击“打开原图”尝试查看。");
					image.insertAdjacentElement("afterend", message);
				}, { once: true });
			}
		}
		return Object.freeze({
			closeImageLightbox,
			openImageLightbox,
			installPreviewImageFallback
		});
	}
	var xnsPreviewLightbox = createPreviewLightbox({
		documentObj: document,
		state,
		qsa,
		createElement,
		getSafeUrlAttribute
	});
	var closeImageLightbox = () => xnsPreviewLightbox.closeImageLightbox();
	var installPreviewImageFallback = (root, options) => xnsPreviewLightbox.installPreviewImageFallback(root, options);
	function createCommentVirtualizer({ windowObj, documentObj, createElement, estimatedHeight = 150, overscanScreens = 2 }) {
		const defaultHeight = Math.max(1, Number(estimatedHeight) || 1);
		let host = null;
		let entries = [];
		let entryKeys = [];
		let itemHeights = new Float64Array(0);
		let bit = new Float64Array(1);
		let bitMask = 1;
		let renderItem = null;
		let onMount = null;
		let onUnmount = null;
		let onUpdate = null;
		let isPinned = null;
		let getViewport = null;
		let viewport = null;
		let frame = 0;
		let destroyed = false;
		let forceIndex = null;
		const mounted = new Map();
		const nodeToIndex = new Map();
		const floorToIndex = new Map();
		const heights = new Map();
		const hasVideoNodes = new WeakSet();
		const spacerPool = [];
		let cachedMarginRootClass = "";
		let cachedRootMargin = -1;
		let cachedChildMargin = -1;
		const keyOf = (entry) => {
			const record = entry?.record || entry;
			return `${record?.postId || ""}:${record?.floor ?? ""}`;
		};
		const isWindowViewport = (value) => !value || value === windowObj || value === windowObj.window;
		function rebuildFenwick() {
			const n = entries.length;
			itemHeights = new Float64Array(n);
			bit = new Float64Array(n + 1);
			for (let i = 0; i < n; i += 1) {
				const h = Math.max(1, heights.get(entryKeys[i]) || defaultHeight);
				itemHeights[i] = h;
				const bitIndex = i + 1;
				bit[bitIndex] += h;
				const parent = bitIndex + (bitIndex & -bitIndex);
				if (parent <= n) bit[parent] += bit[bitIndex];
			}
			bitMask = 1;
			while (bitMask << 1 <= n) bitMask <<= 1;
		}
		function updateItemHeight(index, nextHeight) {
			if (index < 0 || index >= itemHeights.length) return;
			const clamped = Math.max(1, nextHeight);
			const delta = clamped - itemHeights[index];
			if (delta === 0) return;
			itemHeights[index] = clamped;
			for (let i = index + 1; i < bit.length; i += i & -i) bit[i] += delta;
		}
		function prefixSum(count) {
			let total = 0;
			let i = Math.min(entries.length, Math.max(0, count));
			for (; i > 0; i -= i & -i) total += bit[i];
			return total;
		}
		function sumHeights(start, end) {
			if (end <= start || entries.length === 0) return 0;
			return prefixSum(end) - prefixSum(start);
		}
		function findIndexAtOffset(offset) {
			const n = entries.length;
			if (n === 0) return 0;
			const target = Math.max(0, Number(offset) || 0);
			let idx = 0;
			let acc = 0;
			for (let step = bitMask; step > 0; step >>= 1) {
				const next = idx + step;
				if (next <= n && acc + bit[next] <= target) {
					acc += bit[next];
					idx = next;
				}
			}
			return idx;
		}
		function resolveViewport() {
			return (typeof getViewport === "function" ? getViewport() : viewport) || windowObj;
		}
		function getHostOffset(nextViewport) {
			if (isWindowViewport(nextViewport)) return (host?.getBoundingClientRect?.().top || 0) + (Number(windowObj.scrollY) || 0);
			const scrollTop = Math.max(0, Number(nextViewport.scrollTop) || 0);
			const hostRect = host?.getBoundingClientRect?.();
			const viewportRect = nextViewport.getBoundingClientRect?.();
			if (!hostRect || !viewportRect) return Math.max(0, Number(host?.offsetTop) || 0);
			return Math.max(0, hostRect.top - viewportRect.top - (Number(nextViewport.clientTop) || 0) + scrollTop);
		}
		function getViewportMetrics() {
			const nextViewport = resolveViewport();
			if (nextViewport !== viewport) bindViewport(nextViewport);
			if (isWindowViewport(nextViewport)) {
				const scrollTop = Number(windowObj.scrollY) || 0;
				const hostTop = getHostOffset(nextViewport);
				const height = Math.max(1, Number(windowObj.innerHeight) || 800);
				return {
					start: Math.max(0, scrollTop - hostTop),
					end: Math.max(0, scrollTop - hostTop) + height,
					height
				};
			}
			const height = Math.max(1, Number(nextViewport.clientHeight) || 800);
			const scrollTop = Math.max(0, Number(nextViewport.scrollTop) || 0);
			const start = Math.max(0, scrollTop - getHostOffset(nextViewport));
			return {
				start,
				end: start + height,
				height
			};
		}
		function acquireSpacer(slot, height) {
			const px = Math.max(0, Math.round(height));
			let item = spacerPool[slot];
			if (!item) {
				const el = createElement("li", "xns-virtual-spacer");
				el.setAttribute("aria-hidden", "true");
				el.style.height = `${px}px`;
				item = {
					el,
					px
				};
				spacerPool[slot] = item;
			} else if (item.px !== px) {
				item.px = px;
				item.el.style.height = `${px}px`;
			}
			return item.el;
		}
		function defaultPinned(node) {
			if (!node) return false;
			if (node.hasAttribute("data-xns-pinned")) return true;
			for (let child = node.firstElementChild; child; child = child.nextElementSibling) if (child.classList.contains("xns-preview-composer")) return true;
			if (node.querySelector("[aria-expanded=\"true\"]")) return true;
			if (hasVideoNodes.has(node)) {
				const videos = node.getElementsByTagName("video");
				for (let i = 0; i < videos.length; i += 1) if (!videos[i].paused) return true;
			}
			return false;
		}
		function scheduleRender() {
			if (destroyed || frame) return;
			frame = windowObj.requestAnimationFrame(() => {
				frame = 0;
				renderWindow();
			});
		}
		function getVerticalMargin(node) {
			const rootClass = documentObj.documentElement?.className || "";
			if (rootClass !== cachedMarginRootClass) {
				cachedMarginRootClass = rootClass;
				cachedRootMargin = -1;
				cachedChildMargin = -1;
			}
			const isChild = node.classList.contains("xns-comment-child");
			const cached = isChild ? cachedChildMargin : cachedRootMargin;
			if (cached >= 0) return cached;
			let margin = 0;
			try {
				const style = windowObj.getComputedStyle(node);
				margin = (Number.parseFloat(style.marginTop) || 0) + (Number.parseFloat(style.marginBottom) || 0);
			} catch {
				return 0;
			}
			if (isChild) cachedChildMargin = margin;
			else cachedRootMargin = margin;
			return margin;
		}
		function measureNode(node, borderBoxHeight) {
			if (!node) return 0;
			let height;
			if (typeof borderBoxHeight === "number" && borderBoxHeight > 0) height = borderBoxHeight;
			else if (node.getBoundingClientRect) height = node.getBoundingClientRect().height;
			else return 0;
			return Math.max(1, height + getVerticalMargin(node));
		}
		const resizeObserver = typeof windowObj.ResizeObserver === "function" ? new windowObj.ResizeObserver((observations) => {
			let changed = false;
			for (let i = 0; i < observations.length; i += 1) {
				const observation = observations[i];
				const target = observation.target;
				const index = nodeToIndex.get(target);
				if (index === void 0) continue;
				const key = entryKeys[index];
				const boxHeight = observation.borderBoxSize?.[0]?.blockSize;
				const height = measureNode(target, boxHeight);
				if (Math.abs((heights.get(key) || 0) - height) > 1) {
					heights.set(key, height);
					updateItemHeight(index, height);
					changed = true;
				}
			}
			if (changed) scheduleRender();
		}) : null;
		function unmount(index) {
			const node = mounted.get(index);
			if (!node) return;
			resizeObserver?.unobserve(node);
			mounted.delete(index);
			nodeToIndex.delete(node);
			onUnmount?.(node, entries[index], index);
		}
		function reconcileHostChildren(targetChildren) {
			if (!host) return;
			const currentChildren = host.childNodes;
			if (currentChildren.length === targetChildren.length) {
				let identical = true;
				for (let i = 0; i < targetChildren.length; i += 1) if (currentChildren[i] !== targetChildren[i]) {
					identical = false;
					break;
				}
				if (identical) return;
			}
			const targetSet = new Set(targetChildren);
			let child = host.firstChild;
			while (child) {
				const next = child.nextSibling;
				if (!targetSet.has(child)) host.removeChild(child);
				child = next;
			}
			let cursorNode = host.firstChild;
			for (let i = 0; i < targetChildren.length; i += 1) {
				const wanted = targetChildren[i];
				if (cursorNode === wanted) cursorNode = cursorNode.nextSibling;
				else host.insertBefore(wanted, cursorNode);
			}
		}
		function renderWindow() {
			if (destroyed || !host) return;
			if (!entries.length) {
				if (mounted.size > 0) for (const index of Array.from(mounted.keys())) unmount(index);
				if (host.firstChild) host.replaceChildren();
				return;
			}
			const metrics = getViewportMetrics();
			const overscan = Math.max(metrics.height, metrics.height * Math.max(0, Number(overscanScreens) || 0));
			let start = findIndexAtOffset(metrics.start - overscan);
			let end = findIndexAtOffset(metrics.end + overscan) + 1;
			if (start >= entries.length) start = Math.max(0, entries.length - 1);
			end = Math.min(entries.length, Math.max(start + 1, end));
			const pin = typeof isPinned === "function" ? isPinned : defaultPinned;
			let extras = null;
			if (forceIndex !== null && forceIndex >= 0 && forceIndex < entries.length && (forceIndex < start || forceIndex >= end)) extras = [forceIndex];
			const toUnmount = [];
			mounted.forEach((node, index) => {
				if (index >= start && index < end) return;
				if (index === forceIndex) return;
				if (pin(node, entries[index], index)) {
					if (!extras) extras = [index];
					else extras.push(index);
				} else toUnmount.push(index);
			});
			for (let i = 0; i < toUnmount.length; i += 1) unmount(toUnmount[i]);
			let desiredList;
			if (!extras) {
				const count = end - start;
				desiredList = new Array(count);
				for (let i = 0; i < count; i += 1) desiredList[i] = start + i;
			} else {
				const desiredSet = new Set(extras);
				for (let i = start; i < end; i += 1) desiredSet.add(i);
				desiredList = Array.from(desiredSet).sort((a, b) => a - b);
			}
			const newlyMounted = [];
			for (let i = 0; i < desiredList.length; i += 1) {
				const index = desiredList[i];
				if (mounted.has(index)) continue;
				const node = renderItem?.(entries[index], index);
				if (!node) continue;
				mounted.set(index, node);
				nodeToIndex.set(node, index);
				newlyMounted.push({
					index,
					node
				});
			}
			const targetChildren = [];
			let spacerSlot = 0;
			let cursor = 0;
			for (let i = 0; i < desiredList.length; i += 1) {
				const index = desiredList[i];
				if (index > cursor) {
					targetChildren.push(acquireSpacer(spacerSlot, sumHeights(cursor, index)));
					spacerSlot += 1;
				}
				const node = mounted.get(index);
				if (node) targetChildren.push(node);
				cursor = index + 1;
			}
			if (cursor < entries.length) targetChildren.push(acquireSpacer(spacerSlot, sumHeights(cursor, entries.length)));
			reconcileHostChildren(targetChildren);
			if (newlyMounted.length > 0) {
				for (let i = 0; i < newlyMounted.length; i += 1) {
					const { index, node } = newlyMounted[i];
					resizeObserver?.observe(node);
					onMount?.(node, entries[index], index);
					if (node.getElementsByTagName("video").length > 0) hasVideoNodes.add(node);
				}
				if (!resizeObserver) for (let i = 0; i < newlyMounted.length; i += 1) {
					const { index, node } = newlyMounted[i];
					const height = measureNode(node);
					const key = entryKeys[index];
					if (Math.abs((heights.get(key) || 0) - height) > 1) {
						heights.set(key, height);
						updateItemHeight(index, height);
					}
				}
			}
		}
		function bindViewport(nextViewport) {
			if (nextViewport === viewport) return;
			if (viewport?.removeEventListener) {
				viewport.removeEventListener("scroll", scheduleRender);
				viewport.removeEventListener("load", scheduleRender, true);
				viewport.removeEventListener("error", scheduleRender, true);
			}
			viewport = nextViewport || windowObj;
			viewport?.addEventListener?.("scroll", scheduleRender, { passive: true });
			viewport?.addEventListener?.("load", scheduleRender, true);
			viewport?.addEventListener?.("error", scheduleRender, true);
		}
		function setEntries(nextEntries, options = {}) {
			if (destroyed) return;
			if (typeof options.renderItem === "function") renderItem = options.renderItem;
			if (typeof options.onMount === "function") onMount = options.onMount;
			if (typeof options.onUnmount === "function") onUnmount = options.onUnmount;
			if (typeof options.onUpdate === "function") onUpdate = options.onUpdate;
			if (typeof options.isPinned === "function") isPinned = options.isPinned;
			if (typeof options.getViewport === "function") getViewport = options.getViewport;
			const rawList = Array.isArray(nextEntries) ? nextEntries : [];
			const n = rawList.length;
			const normalized = new Array(n);
			const nextEntryKeys = new Array(n);
			const nextKeys = new Set();
			floorToIndex.clear();
			for (let index = 0; index < n; index += 1) {
				const item = {
					...rawList[index],
					index
				};
				normalized[index] = item;
				const key = keyOf(item);
				nextEntryKeys[index] = key;
				nextKeys.add(key);
				const floor = item.record?.floor;
				if (floor !== void 0 && floor !== null) {
					const floorKey = String(floor);
					if (!floorToIndex.has(floorKey)) floorToIndex.set(floorKey, index);
				}
			}
			const staleIndices = [];
			mounted.forEach((_, index) => {
				const oldKey = entryKeys[index];
				const nextKey = nextEntryKeys[index];
				if (!nextKeys.has(oldKey) || oldKey !== nextKey) staleIndices.push(index);
			});
			for (let i = 0; i < staleIndices.length; i += 1) unmount(staleIndices[i]);
			entries = normalized;
			entryKeys = nextEntryKeys;
			rebuildFenwick();
			mounted.forEach((node, index) => onUpdate?.(node, entries[index], index));
			host?.classList.add("xns-virtual-list");
			host?.setAttribute("data-xns-virtual-count", String(entries.length));
			renderWindow();
		}
		function mount(nextHost, options = {}) {
			if (destroyed) return api;
			host = nextHost;
			if (typeof options.renderItem === "function") renderItem = options.renderItem;
			if (typeof options.onMount === "function") onMount = options.onMount;
			if (typeof options.onUnmount === "function") onUnmount = options.onUnmount;
			if (typeof options.onUpdate === "function") onUpdate = options.onUpdate;
			if (typeof options.isPinned === "function") isPinned = options.isPinned;
			if (typeof options.getViewport === "function") getViewport = options.getViewport;
			host?.classList.add("xns-virtual-list");
			host?.setAttribute("data-xns-virtual-count", String(entries.length));
			if (host) host.__xnsVirtualizer = api;
			renderWindow();
			return api;
		}
		function scrollToIndex(index, behavior = "smooth") {
			if (!host || index < 0 || index >= entries.length) return null;
			forceIndex = index;
			renderWindow();
			const nextViewport = resolveViewport();
			const offset = sumHeights(0, index);
			if (isWindowViewport(nextViewport)) {
				const top = getHostOffset(nextViewport) + offset;
				windowObj.scrollTo?.({
					top,
					behavior
				});
			} else nextViewport.scrollTo?.({
				top: getHostOffset(nextViewport) + offset,
				behavior
			});
			forceIndex = null;
			scheduleRender();
			return mounted.get(index) || null;
		}
		function scrollToFloor(floor) {
			const index = floorToIndex.get(String(floor));
			return index === void 0 ? null : scrollToIndex(index, "auto");
		}
		function destroy() {
			if (destroyed) return;
			destroyed = true;
			if (frame) windowObj.cancelAnimationFrame(frame);
			if (viewport?.removeEventListener) {
				viewport.removeEventListener("scroll", scheduleRender);
				viewport.removeEventListener("load", scheduleRender, true);
				viewport.removeEventListener("error", scheduleRender, true);
			}
			resizeObserver?.disconnect();
			for (const index of Array.from(mounted.keys())) unmount(index);
			mounted.clear();
			nodeToIndex.clear();
			floorToIndex.clear();
			spacerPool.length = 0;
			if (host?.__xnsVirtualizer === api) delete host.__xnsVirtualizer;
			host?.classList.remove("xns-virtual-list");
			host?.removeAttribute("data-xns-virtual-count");
			host?.replaceChildren();
		}
		const api = Object.freeze({
			mount,
			setEntries,
			scrollToIndex,
			scrollToFloor,
			destroy
		});
		return api;
	}
	function destroyVirtualLists(root) {
		if (!root) return;
		root.querySelectorAll(".xns-virtual-list").forEach((host) => {
			host.__xnsVirtualizer?.destroy();
		});
	}
	function createPreviewModalUi({ windowObj, documentObj, state, createElement, closeImageLightbox }) {
		function removeBodyLock() {
			if (!state.modal) documentObj.documentElement.style.removeProperty("overflow");
		}
		function createScrollArrow(points) {
			const svg = documentObj.createElementNS("http://www.w3.org/2000/svg", "svg");
			svg.setAttribute("viewBox", "0 0 24 24");
			svg.setAttribute("aria-hidden", "true");
			const polyline = documentObj.createElementNS("http://www.w3.org/2000/svg", "polyline");
			polyline.setAttribute("points", points);
			svg.appendChild(polyline);
			return svg;
		}
		function createRefreshArrow() {
			const svg = documentObj.createElementNS("http://www.w3.org/2000/svg", "svg");
			svg.setAttribute("viewBox", "0 0 24 24");
			svg.setAttribute("aria-hidden", "true");
			const path = documentObj.createElementNS("http://www.w3.org/2000/svg", "path");
			path.setAttribute("d", "M20 11a8 8 0 1 1-2.34-5.66");
			const polyline = documentObj.createElementNS("http://www.w3.org/2000/svg", "polyline");
			polyline.setAttribute("points", "20 4 20 11 13 11");
			svg.append(path, polyline);
			return svg;
		}
		function createRefreshButton(onClick) {
			const button = createElement("button", "xns-modal-tool xns-refresh-post");
			button.type = "button";
			button.title = "刷新帖子";
			button.setAttribute("aria-label", "刷新帖子");
			button.append(createRefreshArrow(), createElement("span", "xns-modal-tool-label", "刷新"));
			button.addEventListener("click", onClick);
			return button;
		}
		function createShareButton(onClick) {
			const button = createElement("button", "xns-modal-tool xns-modal-share");
			button.type = "button";
			button.title = "复制帖子链接";
			button.setAttribute("aria-label", "复制帖子链接");
			const label = createElement("span", "xns-modal-tool-label", "分享");
			button.append(createCopyIcon(), label);
			button.addEventListener("click", () => {
				onClick?.({ setLabel: (value) => {
					label.textContent = value;
				} });
			});
			return button;
		}
		function createCopyIcon() {
			const svg = documentObj.createElementNS("http://www.w3.org/2000/svg", "svg");
			svg.setAttribute("viewBox", "0 0 24 24");
			svg.setAttribute("aria-hidden", "true");
			const back = documentObj.createElementNS("http://www.w3.org/2000/svg", "rect");
			back.setAttribute("x", "5");
			back.setAttribute("y", "5");
			back.setAttribute("width", "11");
			back.setAttribute("height", "13");
			back.setAttribute("rx", "2");
			const front = documentObj.createElementNS("http://www.w3.org/2000/svg", "path");
			front.setAttribute("d", "M9 5V4a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2");
			svg.append(back, front);
			return svg;
		}
		function installPreviewScrollButtons(dialog, body) {
			const group = createElement("div", "xns-preview-scroll-btns");
			group.setAttribute("role", "toolbar");
			group.setAttribute("aria-label", "阅读导航");
			const top = createElement("button", "xns-scroll-btn xns-to-top");
			top.type = "button";
			top.title = "回到顶部";
			top.setAttribute("aria-label", "回到顶部");
			top.setAttribute("data-xns-tip", "回到顶部");
			top.appendChild(createScrollArrow("18 15 12 9 6 15"));
			const bottom = createElement("button", "xns-scroll-btn xns-to-bottom");
			bottom.type = "button";
			bottom.title = "回到底部";
			bottom.setAttribute("aria-label", "回到底部");
			bottom.setAttribute("data-xns-tip", "回到底部");
			bottom.appendChild(createScrollArrow("6 9 12 15 18 9"));
			const scrollTo = (edge) => {
				const topPosition = edge === "bottom" ? Math.max(0, body.scrollHeight - body.clientHeight) : 0;
				body.scrollTo({
					top: topPosition,
					behavior: "smooth"
				});
			};
			top.addEventListener("click", () => scrollTo("top"));
			bottom.addEventListener("click", () => scrollTo("bottom"));
			group.append(top, bottom);
			dialog.appendChild(group);
			let updateFrame = 0;
			const update = () => {
				updateFrame = 0;
				const distanceFromBottom = body.scrollHeight - (body.scrollTop + body.clientHeight);
				top.classList.toggle("hidden", body.scrollTop <= 300);
				bottom.classList.toggle("hidden", distanceFromBottom <= 300);
			};
			const scheduleUpdate = () => {
				if (updateFrame) return;
				updateFrame = windowObj.requestAnimationFrame(update);
			};
			const cleanup = () => {
				if (updateFrame) {
					windowObj.cancelAnimationFrame(updateFrame);
					updateFrame = 0;
				}
				body.removeEventListener("scroll", scheduleUpdate);
				windowObj.removeEventListener("resize", scheduleUpdate);
				mutationObserver?.disconnect();
				resizeObserver?.disconnect();
				group.remove();
			};
			const mutationObserver = windowObj.MutationObserver ? new windowObj.MutationObserver(scheduleUpdate) : null;
			const resizeObserver = windowObj.ResizeObserver ? new windowObj.ResizeObserver(scheduleUpdate) : null;
			body.addEventListener("scroll", scheduleUpdate, { passive: true });
			windowObj.addEventListener("resize", scheduleUpdate, { passive: true });
			mutationObserver?.observe(body, {
				childList: true,
				subtree: true
			});
			resizeObserver?.observe(body);
			scheduleUpdate();
			update();
			return cleanup;
		}
		function closeModal() {
			closeImageLightbox();
			const modal = state.modal;
			modal?.requestController?.abort();
			modal?.replySyncController?.abort();
			modal?.refreshScrollCleanup?.();
			modal?.scrollCleanup?.();
			if (modal?.body) destroyVirtualLists(modal.body);
			modal?.overlay?.remove();
			state.modal = null;
			removeBodyLock();
		}
		function createCloseButton(onClick) {
			const button = createElement("button", "xns-modal-close", "×");
			button.type = "button";
			button.setAttribute("aria-label", "关闭");
			button.title = "关闭预览（Esc）";
			button.addEventListener("click", onClick);
			return button;
		}
		return Object.freeze({
			removeBodyLock,
			installPreviewScrollButtons,
			closeModal,
			createCloseButton,
			createRefreshButton,
			createShareButton
		});
	}
	var xnsPreviewModalUi = createPreviewModalUi({
		windowObj: window,
		documentObj: document,
		state,
		createElement,
		closeImageLightbox
	});
	var closeModal = () => xnsPreviewModalUi.closeModal();
	var createCloseButton = (onClick) => xnsPreviewModalUi.createCloseButton(onClick);
	var createRefreshButton = (onClick) => xnsPreviewModalUi.createRefreshButton(onClick);
	var createShareButton = (onClick) => xnsPreviewModalUi.createShareButton(onClick);
	var installPreviewScrollButtons = (dialog, body) => xnsPreviewModalUi.installPreviewScrollButtons(dialog, body);
	function createAppEvents({ state, getMenuActionKey, getActionContext, runPreviewAction, closeImageLightbox, closeModal }) {
		function handlePreviewActionClick(event) {
			const menuItem = event.target?.closest?.(".xns-preview-menu > .menu-item") || null;
			if (!menuItem) return;
			const inPreview = Boolean(menuItem.closest(".xns-overlay .xns-preview-content"));
			const inPost = Boolean(menuItem.closest(".comment-container"));
			if (!inPreview && !inPost) return;
			const comment = menuItem.closest(".content-item");
			const action = menuItem.dataset.xnsAction || getMenuActionKey(menuItem);
			if (!comment) return;
			if (inPost && !action && (menuItem.textContent || "").trim() === "编辑") {
				if (state.post?.prepareNativeEdit?.(comment)) {
					event.preventDefault();
					event.stopImmediatePropagation();
				}
				return;
			}
			if (!action) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			runPreviewAction(action, menuItem, comment, getActionContext(menuItem));
		}
		function handleKeydown(event) {
			const eventTarget = event.target;
			const menuItem = eventTarget?.closest?.(".xns-preview-menu > .menu-item") || null;
			if (menuItem && (event.key === "Enter" || event.key === " ")) {
				event.preventDefault();
				menuItem.click();
				return;
			}
			const inEditor = eventTarget?.closest?.("textarea, input, [contenteditable=\"true\"]");
			if (event.key !== "Escape") return;
			if (inEditor) return;
			if (state.settingsPanel) {
				event.preventDefault();
				state.settingsPanel.close?.();
				return;
			}
			if (state.lightbox) {
				event.preventDefault();
				closeImageLightbox();
			} else if (state.modal) closeModal();
		}
		return Object.freeze({
			handlePreviewActionClick,
			handleKeydown
		});
	}
	var xnsAppEvents = createAppEvents({
		state,
		getMenuActionKey,
		getActionContext,
		runPreviewAction,
		closeImageLightbox,
		closeModal
	});
	var handlePreviewActionClick = (event) => xnsAppEvents.handlePreviewActionClick(event);
	var handleKeydown = (event) => xnsAppEvents.handleKeydown(event);
	function createVoteFeature({ windowObj, documentObj, qs, qsa, createElement, parseSameOriginUrl, safePositiveInt, dynamicSign, postAction, getActionContext, fetchFn }) {
		function getVoteIdFromLink(link) {
			const href = link.getAttribute("data-href") || link.getAttribute("href") || "";
			const match = /nsapp:\/\/vote\?id=(\d+)/.exec(href);
			return match ? safePositiveInt(match[1]) : null;
		}
		async function fetchVoteInfo(voteId) {
			const endpoint = parseSameOriginUrl(`/api/vote/info/${voteId}`);
			if (!endpoint) throw new Error("投票地址非法");
			const headers = {
				Accept: "application/json",
				"X-Requested-With": "XMLHttpRequest"
			};
			if (windowObj.crypto?.subtle) headers["x-dynamic-sign"] = await dynamicSign("GET", endpoint.href, "");
			const response = await fetchFn(endpoint.href, {
				method: "GET",
				credentials: "same-origin",
				cache: "no-store",
				redirect: "error",
				referrerPolicy: "same-origin",
				headers
			});
			const text = await response.text();
			let data = null;
			try {
				data = text ? JSON.parse(text) : null;
			} catch {}
			if (!response.ok || !data || data.success === false) throw new Error(data?.message || `HTTP ${response.status}`);
			return data;
		}
		function hasVoteResults(vote) {
			return (vote.items || []).some((item) => typeof item.count === "number");
		}
		function buildVoteResults(vote) {
			const items = vote.items || [];
			const total = items.reduce((sum, item) => sum + (typeof item.count === "number" ? item.count : 0), 0);
			const box = createElement("div", "xns-vote-results");
			items.forEach((item) => {
				const count = typeof item.count === "number" ? item.count : 0;
				const percent = total > 0 ? Math.round(count / total * 100) : 0;
				const row = createElement("div", `xns-vote-result${item.voted ? " xns-vote-mine" : ""}`);
				const head = createElement("div", "xns-vote-result-head");
				head.appendChild(createElement("div", "vote-item-text", item.text || ""));
				head.appendChild(createElement("div", "xns-vote-result-meta", `${count} 票${item.voted ? "（已选）" : ""}`));
				row.appendChild(head);
				const barWrap = createElement("div", "xns-vote-bar-wrap");
				const bar = createElement("div", `xns-vote-bar${count > 0 ? "" : " xns-vote-bar-empty"}`);
				bar.style.width = `${percent}%`;
				if (count > 0) bar.appendChild(documentObj.createTextNode(`${percent}%`));
				barWrap.appendChild(bar);
				row.appendChild(barWrap);
				box.appendChild(row);
			});
			box.appendChild(createElement("div", "xns-vote-total", `共 ${total} 票${vote.locked ? " · 已结束" : ""}`));
			return box;
		}
		function buildVotePanel(vote) {
			const panel = createElement("div", "vote-panel xns-vote-panel");
			panel.dataset.xnsVoteId = String(vote.id);
			const title = createElement("h2", "xns-vote-title", vote.title || "投票");
			title.style.textAlign = "center";
			title.style.fontSize = "1.2rem";
			panel.appendChild(title);
			if (hasVoteResults(vote)) {
				panel.appendChild(buildVoteResults(vote));
				panel.appendChild(createElement("div", "xns-vote-note", `nsapp://vote?id=${vote.id}${vote.isPublic ? " (公开投票)" : ""}${vote.locked ? " · 已结束" : ""}`));
				return panel;
			}
			const single = vote.multiple !== true;
			const wrapper = createElement("fieldset", "vote-stat-wrapper");
			(vote.items || []).forEach((item) => {
				const stat = createElement("div", `vote-stat${item.voted ? " voted" : " not-voted"}`);
				const input = documentObj.createElement("input");
				input.type = single ? "radio" : "checkbox";
				input.name = "vote-item";
				input.value = String(item.vote_item_id);
				if (item.voted) input.checked = true;
				const label = createElement("label", "pure-checkbox");
				label.appendChild(input);
				label.appendChild(createElement("div", "vote-item-text", item.text || ""));
				stat.appendChild(label);
				wrapper.appendChild(stat);
			});
			panel.appendChild(wrapper);
			const buttons = createElement("fieldset", "op-buttons");
			const submit = createElement("button", "pure-button pure-button-primary add-margin", vote.locked ? "已结束" : "投票");
			submit.type = "button";
			if (vote.locked) submit.setAttribute("disabled", "");
			buttons.appendChild(submit);
			panel.appendChild(buttons);
			panel.appendChild(createElement("div", "xns-vote-note", `nsapp://vote?id=${vote.id}${vote.isPublic ? " (公开投票)" : ""}`));
			return panel;
		}
		function mountVotePanel(link, data) {
			if (!link.isConnected) return;
			const vote = data?.vote;
			if (!vote || !Array.isArray(vote.items)) return;
			link.replaceWith(buildVotePanel(vote));
		}
		function scheduleVoteInfo(link, voteId) {
			const load = () => {
				if (!link.isConnected) return;
				fetchVoteInfo(voteId).then((data) => mountVotePanel(link, data)).catch(() => {
					if (link.isConnected) link.textContent = link.textContent || `投票 #${voteId}（需登录）`;
				});
			};
			if (typeof windowObj.IntersectionObserver === "function") {
				let observer = null;
				observer = new windowObj.IntersectionObserver((entries) => {
					if (!entries.some((entry) => entry.isIntersecting)) return;
					observer?.disconnect();
					load();
				}, { rootMargin: "600px 0px" });
				observer.observe(link);
				return;
			}
			if (typeof windowObj.requestIdleCallback === "function") windowObj.requestIdleCallback(load, { timeout: 1e3 });
			else windowObj.setTimeout(load, 0);
		}
		function installPreviewVotePanels(root, options = {}) {
			if (!root) return;
			const isAnchorRoot = root.localName === "a";
			const anchors = root.getElementsByTagName("a");
			if (!isAnchorRoot && anchors.length === 0) return;
			const isPreviewRoot = Boolean(root.classList.contains("xns-preview-content") || root.closest(".xns-preview-content"));
			const owner = root.classList.contains("content-item") ? root : null;
			const processLink = (link) => {
				const dataHref = link.getAttribute("data-href");
				const href = link.getAttribute("href");
				if (!(dataHref?.startsWith("nsapp://vote") || href?.startsWith("nsapp://vote"))) return;
				if (!isPreviewRoot && !link.closest(".xns-preview-content")) return;
				if (owner && link.closest(".content-item") !== owner) return;
				if (options.skipRemote && (link.hasAttribute("data-xns-remote") || link.closest("[data-xns-remote]"))) return;
				if (link.dataset.xnsVoteBound === "true") return;
				const voteId = getVoteIdFromLink(link);
				if (voteId === null) return;
				link.dataset.xnsVoteBound = "true";
				scheduleVoteInfo(link, voteId);
			};
			if (isAnchorRoot) processLink(root);
			for (let i = 0; i < anchors.length; i += 1) processLink(anchors[i]);
		}
		function getVoteStatus(panel) {
			let status = qs(panel, ".xns-vote-status");
			if (!status) {
				status = createElement("div", "xns-vote-status");
				panel.appendChild(status);
			}
			return status;
		}
		function handleVoteClick(event) {
			const button = event.target?.closest?.(".xns-vote-panel button") || null;
			if (!button || button.disabled) return;
			const panel = button.closest(".xns-vote-panel");
			if (!panel || panel.dataset.xnsVotePending === "true") return;
			const inPreview = Boolean(panel.closest(".xns-overlay .xns-preview-content"));
			const inRemote = Boolean(panel.closest("[data-xns-remote]"));
			if (!inPreview && !inRemote) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			const selected = qsa(panel, "input[name=\"vote-item\"]:checked").map((input) => input.value);
			const status = getVoteStatus(panel);
			if (!selected.length) {
				status.textContent = "请先选择选项。";
				return;
			}
			panel.dataset.xnsVotePending = "true";
			button.setAttribute("disabled", "");
			status.textContent = "正在投票…";
			const voteId = safePositiveInt(panel.dataset.xnsVoteId || "");
			postAction("/api/vote/voteforitem", { ids: selected.map((value) => Number(value)) }, { context: getActionContext(button) }).then(async () => {
				let refreshed = null;
				if (voteId !== null) try {
					refreshed = await fetchVoteInfo(voteId);
				} catch {}
				if (!panel.isConnected) return;
				if (refreshed?.vote) panel.replaceWith(buildVotePanel(refreshed.vote));
				else {
					status.textContent = "投票成功，感谢参与。";
					button.textContent = "已投票";
				}
			}).catch((error) => {
				status.textContent = `投票失败：${error?.message || "网络错误"}`;
				button.removeAttribute("disabled");
				panel.dataset.xnsVotePending = "";
			});
		}
		return Object.freeze({
			installPreviewVotePanels,
			handleVoteClick,
			fetchVoteInfo
		});
	}
	var xnsVoteFeature = createVoteFeature({
		windowObj: window,
		documentObj: document,
		qs,
		qsa,
		createElement,
		parseSameOriginUrl,
		safePositiveInt,
		dynamicSign,
		postAction,
		getActionContext,
		fetchFn: window.fetch.bind(window)
	});
	var installPreviewVotePanels = (root, options) => xnsVoteFeature.installPreviewVotePanels(root, options);
	var handleVoteClick = (event) => xnsVoteFeature.handleVoteClick(event);
	function buildReplyTree(records) {
		const n = records.length;
		if (n === 0) return [];
		const floorToIdx = new Map();
		for (let i = 0; i < n; i += 1) {
			const record = records[i];
			floorToIdx.set(record.floor, i);
			record.parent = null;
			record.children = [];
		}
		const parentIdx = new Int32Array(n).fill(-1);
		for (let i = 0; i < n; i += 1) {
			const record = records[i];
			if (record.pinned) continue;
			const targetFloor = record.reply?.targetFloor;
			if (!targetFloor) continue;
			const targetIdx = floorToIdx.get(targetFloor);
			if (targetIdx !== void 0 && targetIdx !== i) {
				const target = records[targetIdx];
				record.parent = target;
				parentIdx[i] = targetIdx;
				target.children.push(record);
			}
		}
		const state = new Int32Array(n);
		const path = new Int32Array(n);
		for (let i = 0; i < n; i += 1) {
			if (parentIdx[i] < 0) {
				state[i] = -1;
				continue;
			}
			if (state[i] === -1) continue;
			const passId = i + 1;
			let cur = i;
			let pathLen = 0;
			let cyclic = false;
			while (cur >= 0) {
				const st = state[cur];
				if (st === -1) break;
				if (st === passId) {
					cyclic = true;
					break;
				}
				state[cur] = passId;
				path[pathLen] = cur;
				pathLen += 1;
				cur = parentIdx[cur];
			}
			if (cyclic) {
				const record = records[i];
				const parent = record.parent;
				if (parent) {
					const index = parent.children.indexOf(record);
					if (index >= 0) parent.children.splice(index, 1);
				}
				record.parent = null;
				parentIdx[i] = -1;
				state[i] = -1;
			} else for (let k = 0; k < pathLen; k += 1) state[path[k]] = -1;
		}
		const compareOrder = (a, b) => a.page * 1e5 + a.index - (b.page * 1e5 + b.index);
		const roots = [];
		for (let i = 0; i < n; i += 1) {
			const record = records[i];
			if (record.children.length > 1) record.children.sort(compareOrder);
			if (!record.parent) roots.push(record);
		}
		if (roots.length > 1) roots.sort((a, b) => {
			if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
			return compareOrder(a, b);
		});
		return roots;
	}
	var THREAD_LEVEL_LIMIT = 8;
	function threadLevel(depth) {
		return Math.min(depth, THREAD_LEVEL_LIMIT);
	}
	function threadColumn(depth) {
		return Math.min(depth, 7);
	}
	var EMPTY_FULL = [];
	function flattenReplyTree(records) {
		const flat = [];
		const roots = buildReplyTree(records);
		const stack = [];
		for (let i = roots.length - 1; i >= 0; i -= 1) stack.push({
			record: roots[i],
			depth: 0,
			thread: {
				full: EMPTY_FULL,
				stop: -1
			}
		});
		while (stack.length > 0) {
			const entry = stack.pop();
			flat.push(entry);
			const children = entry.record.children;
			const childCount = children.length;
			if (childCount === 0) continue;
			const nextDepth = entry.depth + 1;
			const col = threadColumn(entry.depth);
			const parentFull = entry.thread.full;
			stack.push({
				record: children[childCount - 1],
				depth: nextDepth,
				thread: {
					full: parentFull,
					stop: col
				}
			});
			if (childCount > 1) {
				const nonLastThread = {
					full: parentFull.length ? parentFull.concat(col) : [col],
					stop: -1
				};
				for (let i = childCount - 2; i >= 0; i -= 1) stack.push({
					record: children[i],
					depth: nextDepth,
					thread: nonLastThread
				});
			}
		}
		return flat;
	}
	function createRecordMerger(initial) {
		const byFloor = new Map();
		const records = [];
		function add(group) {
			if (!Array.isArray(group)) return records;
			for (let i = 0; i < group.length; i += 1) {
				const record = group[i];
				if (!record) continue;
				const key = record.floor;
				const existingIndex = byFloor.get(key);
				if (existingIndex === void 0) {
					byFloor.set(key, records.length);
					records.push(record);
				} else if (record.current) records[existingIndex] = record;
			}
			return records;
		}
		if (initial) add(initial);
		return {
			records,
			add
		};
	}
	function mergeCommentRecords(...groups) {
		const merger = createRecordMerger();
		for (let i = 0; i < groups.length; i += 1) merger.add(groups[i]);
		return merger.records;
	}
	function createPreferences({ windowObj, documentObj, state, storageKey, defaultMode, maxPage, defaultMaxPages }) {
		const defaults = Object.freeze({
			mode: defaultMode,
			maxPages: defaultMaxPages,
			density: "comfortable",
			theme: "auto"
		});
		let values = { ...defaults };
		let ownsDarkClass = false;
		function normalize(raw = {}) {
			const mode = raw.mode === "original" ? "original" : defaultMode;
			const requestedPages = Number(raw.maxPages);
			return {
				mode,
				maxPages: [
					10,
					20,
					25,
					30,
					maxPage
				].includes(requestedPages) ? requestedPages : defaultMaxPages,
				density: raw.density === "compact" ? "compact" : "comfortable",
				theme: raw.theme === "dark" ? "dark" : "auto"
			};
		}
		function read() {
			try {
				return normalize(JSON.parse(windowObj.localStorage?.getItem(storageKey) || "{}"));
			} catch {
				return { ...defaults };
			}
		}
		function apply() {
			const root = documentObj.documentElement;
			if (!root) return;
			root.classList.toggle("xns-density-compact", values.density === "compact");
			if (values.theme === "dark") {
				if (!root.classList.contains("dark-layout")) {
					root.classList.add("dark-layout");
					ownsDarkClass = true;
				}
			} else if (ownsDarkClass) {
				root.classList.remove("dark-layout");
				ownsDarkClass = false;
			}
		}
		function save() {
			try {
				windowObj.localStorage?.setItem(storageKey, JSON.stringify(values));
			} catch {}
		}
		function update(patch = {}) {
			values = normalize({
				...values,
				...patch
			});
			state.mode = values.mode;
			save();
			apply();
			return { ...values };
		}
		function reset() {
			return update(defaults);
		}
		values = read();
		state.mode = values.mode;
		apply();
		return Object.freeze({
			get: () => ({ ...values }),
			update,
			reset,
			getMaxPage: () => values.maxPages,
			apply
		});
	}
	var xnsPreferences = createPreferences({
		windowObj: window,
		documentObj: document,
		state,
		storageKey: "xns-comment-preview-settings",
		defaultMode: DEFAULT_MODE,
		maxPage: 50,
		defaultMaxPages: 25
	});
	var getSettings = () => xnsPreferences.get();
	var updateSettings = (patch) => xnsPreferences.update(patch);
	var resetSettings = () => xnsPreferences.reset();
	var getMaxPage = () => xnsPreferences.getMaxPage();
	function createIdentityService({ documentObj, getSsrState }) {
		let resolved = false;
		let uid = null;
		let nullCachedInTick = false;
		function uidFromHref(href) {
			const match = String(href || "").match(/\/space\/(\d+)/);
			return match ? String(match[1]) : null;
		}
		function fromPageState() {
			const user = getSsrState(documentObj)?.user;
			const value = user && (user.id ?? user.uid ?? user.userId ?? user.memberId ?? user.member_id);
			return value === void 0 || value === null ? null : String(value);
		}
		function fromUserMenu() {
			for (const selector of [
				"[data-user-id]",
				".user-menu a[href^=\"/space/\"]",
				".user-profile a[href^=\"/space/\"]",
				".member-profile a[href^=\"/space/\"]",
				"header a[href^=\"/space/\"][title]",
				"aside a[href^=\"/space/\"][title]"
			]) {
				const nodes = documentObj.querySelectorAll(selector);
				for (const node of nodes) {
					const value = node.getAttribute("data-user-id") || node.getAttribute("href");
					const result = uidFromHref(value) || (/^\d+$/.test(value || "") ? String(value) : null);
					if (result) return result;
				}
			}
			return null;
		}
		function currentUserUid() {
			if (resolved) return uid;
			if (nullCachedInTick) return null;
			uid = fromPageState() || fromUserMenu();
			if (uid) resolved = true;
			else {
				nullCachedInTick = true;
				queueMicrotask(() => {
					nullCachedInTick = false;
				});
			}
			return uid;
		}
		return Object.freeze({ currentUserUid });
	}
	var { currentUserUid } = createIdentityService({
		documentObj: document,
		getSsrState
	});
	function getCurrentUserUid() {
		return currentUserUid();
	}
	function _OverloadYield(e, d) {
		this.v = e, this.k = d;
	}
	function _arrayLikeToArray(r, a) {
		(null == a || a > r.length) && (a = r.length);
		for (var e = 0, n = Array(a); e < a; e++) n[e] = r[e];
		return n;
	}
	function _arrayWithHoles(r) {
		if (Array.isArray(r)) return r;
	}
	function _iterableToArrayLimit(r, l) {
		var t = null == r ? null : "undefined" != typeof Symbol && r[Symbol.iterator] || r["@@iterator"];
		if (null != t) {
			var e, n, i, u, a = [], f = !0, o = !1;
			try {
				if (i = (t = t.call(r)).next, 0 === l) {
					if (Object(t) !== t) return;
					f = !1;
				} else for (; !(f = (e = i.call(t)).done) && (a.push(e.value), a.length !== l); f = !0);
			} catch (r) {
				o = !0, n = r;
			} finally {
				try {
					if (!f && null != t.return && (u = t.return(), Object(u) !== u)) return;
				} finally {
					if (o) throw n;
				}
			}
			return a;
		}
	}
	function _nonIterableRest() {
		throw new TypeError("Invalid attempt to destructure non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method.");
	}
	function _slicedToArray(r, e) {
		return _arrayWithHoles(r) || _iterableToArrayLimit(r, e) || _unsupportedIterableToArray(r, e) || _nonIterableRest();
	}
	function _unsupportedIterableToArray(r, a) {
		if (r) {
			if ("string" == typeof r) return _arrayLikeToArray(r, a);
			var t = {}.toString.call(r).slice(8, -1);
			return "Object" === t && r.constructor && (t = r.constructor.name), "Map" === t || "Set" === t ? Array.from(r) : "Arguments" === t || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(t) ? _arrayLikeToArray(r, a) : void 0;
		}
	}
	function AsyncGenerator(e) {
		var t, n;
		function resume(t, n) {
			try {
				var r = e[t](n), o = r.value, u = o instanceof _OverloadYield;
				Promise.resolve(u ? o.v : o).then(function(n) {
					if (u) {
						var i = "return" === t && o.k ? t : "next";
						if (!o.k || n.done) return resume(i, n);
						n = e[i](n).value;
					}
					settle(!!r.done, n);
				}, function(e) {
					resume("throw", e);
				});
			} catch (e) {
				settle(2, e);
			}
		}
		function settle(e, r) {
			2 === e ? t.reject(r) : t.resolve({
				value: r,
				done: e
			}), (t = t.next) ? resume(t.key, t.arg) : n = null;
		}
		this._invoke = function(e, r) {
			return new Promise(function(o, u) {
				var i = {
					key: e,
					arg: r,
					resolve: o,
					reject: u,
					next: null
				};
				n ? n = n.next = i : (t = n = i, resume(e, r));
			});
		}, "function" != typeof e.return && (this.return = void 0);
	}
	AsyncGenerator.prototype["function" == typeof Symbol && Symbol.asyncIterator || "@@asyncIterator"] = function() {
		return this;
	}, AsyncGenerator.prototype.next = function(e) {
		return this._invoke("next", e);
	}, AsyncGenerator.prototype.throw = function(e) {
		return this._invoke("throw", e);
	}, AsyncGenerator.prototype.return = function(e) {
		return this._invoke("return", e);
	};
	var entries = Object.entries;
	var setPrototypeOf = Object.setPrototypeOf;
	var isFrozen = Object.isFrozen;
	var getPrototypeOf = Object.getPrototypeOf;
	var getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
	var freeze = Object.freeze;
	var seal = Object.seal;
	var create = Object.create;
	var _ref = typeof Reflect !== "undefined" && Reflect;
	var apply = _ref.apply;
	var construct = _ref.construct;
	if (!freeze) freeze = function freeze(x) {
		return x;
	};
	if (!seal) seal = function seal(x) {
		return x;
	};
	if (!apply) apply = function apply(func, thisArg) {
		for (var _len = arguments.length, args = new Array(_len > 2 ? _len - 2 : 0), _key = 2; _key < _len; _key++) args[_key - 2] = arguments[_key];
		return func.apply(thisArg, args);
	};
	if (!construct) construct = function construct(Func) {
		for (var _len2 = arguments.length, args = new Array(_len2 > 1 ? _len2 - 1 : 0), _key2 = 1; _key2 < _len2; _key2++) args[_key2 - 1] = arguments[_key2];
		return new Func(...args);
	};
	var arrayForEach = unapply(Array.prototype.forEach);
	Array.prototype.indexOf;
	var arrayLastIndexOf = unapply(Array.prototype.lastIndexOf);
	var arrayPop = unapply(Array.prototype.pop);
	var arrayPush = unapply(Array.prototype.push);
	Array.prototype.slice;
	var arraySplice = unapply(Array.prototype.splice);
	var arrayIsArray = Array.isArray;
	var stringToLowerCase = unapply(String.prototype.toLowerCase);
	var stringToString = unapply(String.prototype.toString);
	var stringMatch = unapply(String.prototype.match);
	var stringReplace = unapply(String.prototype.replace);
	var stringIndexOf = unapply(String.prototype.indexOf);
	var stringTrim = unapply(String.prototype.trim);
	var numberToString = unapply(Number.prototype.toString);
	var booleanToString = unapply(Boolean.prototype.toString);
	var bigintToString = typeof BigInt === "undefined" ? null : unapply(BigInt.prototype.toString);
	var symbolToString = typeof Symbol === "undefined" ? null : unapply(Symbol.prototype.toString);
	var objectHasOwnProperty = unapply(Object.prototype.hasOwnProperty);
	var objectToString = unapply(Object.prototype.toString);
	var regExpTest = unapply(RegExp.prototype.test);
	var typeErrorCreate = unconstruct(TypeError);
	function unapply(func) {
		return function(thisArg) {
			if (thisArg instanceof RegExp) thisArg.lastIndex = 0;
			for (var _len3 = arguments.length, args = new Array(_len3 > 1 ? _len3 - 1 : 0), _key3 = 1; _key3 < _len3; _key3++) args[_key3 - 1] = arguments[_key3];
			return apply(func, thisArg, args);
		};
	}
	function unconstruct(Func) {
		return function() {
			for (var _len4 = arguments.length, args = new Array(_len4), _key4 = 0; _key4 < _len4; _key4++) args[_key4] = arguments[_key4];
			return construct(Func, args);
		};
	}
	function addToSet(set, array) {
		let transformCaseFunc = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : stringToLowerCase;
		if (setPrototypeOf) setPrototypeOf(set, null);
		if (!arrayIsArray(array)) return set;
		let l = array.length;
		while (l--) {
			let element = array[l];
			if (typeof element === "string") {
				const lcElement = transformCaseFunc(element);
				if (lcElement !== element) {
					if (!isFrozen(array)) array[l] = lcElement;
					element = lcElement;
				}
			}
			set[element] = true;
		}
		return set;
	}
	function cleanArray(array) {
		for (let index = 0; index < array.length; index++) if (!objectHasOwnProperty(array, index)) array[index] = null;
		return array;
	}
	function clone(object) {
		const newObject = create(null);
		for (const _ref2 of entries(object)) {
			var _ref3 = _slicedToArray(_ref2, 2);
			const property = _ref3[0];
			const value = _ref3[1];
			if (objectHasOwnProperty(object, property)) {
				if (arrayIsArray(value)) newObject[property] = cleanArray(value);
				else if (value && typeof value === "object" && value.constructor === Object) newObject[property] = clone(value);
				else newObject[property] = value;
			}
		}
		return newObject;
	}
	function stringifyValue(value) {
		switch (typeof value) {
			case "string": return value;
			case "number": return numberToString(value);
			case "boolean": return booleanToString(value);
			case "bigint": return bigintToString ? bigintToString(value) : "0";
			case "symbol": return symbolToString ? symbolToString(value) : "Symbol()";
			case "undefined": return objectToString(value);
			case "function":
			case "object": {
				if (value === null) return objectToString(value);
				const valueAsRecord = value;
				const valueToString = lookupGetter(valueAsRecord, "toString");
				if (typeof valueToString === "function") {
					const stringified = valueToString(valueAsRecord);
					return typeof stringified === "string" ? stringified : objectToString(stringified);
				}
				return objectToString(value);
			}
			default: return objectToString(value);
		}
	}
	function lookupGetter(object, prop) {
		while (object !== null) {
			const desc = getOwnPropertyDescriptor(object, prop);
			if (desc) {
				if (desc.get) return unapply(desc.get);
				if (typeof desc.value === "function") return unapply(desc.value);
			}
			object = getPrototypeOf(object);
		}
		function fallbackValue() {
			return null;
		}
		return fallbackValue;
	}
	function isRegex(value) {
		try {
			regExpTest(value, "");
			return true;
		} catch (_unused) {
			return false;
		}
	}
	var html$1 = freeze([
		"a",
		"abbr",
		"acronym",
		"address",
		"area",
		"article",
		"aside",
		"audio",
		"b",
		"bdi",
		"bdo",
		"big",
		"blink",
		"blockquote",
		"body",
		"br",
		"button",
		"canvas",
		"caption",
		"center",
		"cite",
		"code",
		"col",
		"colgroup",
		"content",
		"data",
		"datalist",
		"dd",
		"decorator",
		"del",
		"details",
		"dfn",
		"dialog",
		"dir",
		"div",
		"dl",
		"dt",
		"element",
		"em",
		"fieldset",
		"figcaption",
		"figure",
		"font",
		"footer",
		"form",
		"h1",
		"h2",
		"h3",
		"h4",
		"h5",
		"h6",
		"head",
		"header",
		"hgroup",
		"hr",
		"html",
		"i",
		"img",
		"input",
		"ins",
		"kbd",
		"label",
		"legend",
		"li",
		"main",
		"map",
		"mark",
		"marquee",
		"menu",
		"menuitem",
		"meter",
		"nav",
		"nobr",
		"ol",
		"optgroup",
		"option",
		"output",
		"p",
		"picture",
		"pre",
		"progress",
		"q",
		"rp",
		"rt",
		"ruby",
		"s",
		"samp",
		"search",
		"section",
		"select",
		"shadow",
		"slot",
		"small",
		"source",
		"spacer",
		"span",
		"strike",
		"strong",
		"style",
		"sub",
		"summary",
		"sup",
		"table",
		"tbody",
		"td",
		"template",
		"textarea",
		"tfoot",
		"th",
		"thead",
		"time",
		"tr",
		"track",
		"tt",
		"u",
		"ul",
		"var",
		"video",
		"wbr"
	]);
	var svg$1 = freeze([
		"svg",
		"a",
		"altglyph",
		"altglyphdef",
		"altglyphitem",
		"animatecolor",
		"animatemotion",
		"animatetransform",
		"circle",
		"clippath",
		"defs",
		"desc",
		"ellipse",
		"enterkeyhint",
		"exportparts",
		"filter",
		"font",
		"g",
		"glyph",
		"glyphref",
		"hkern",
		"image",
		"inputmode",
		"line",
		"lineargradient",
		"marker",
		"mask",
		"metadata",
		"mpath",
		"part",
		"path",
		"pattern",
		"polygon",
		"polyline",
		"radialgradient",
		"rect",
		"stop",
		"style",
		"switch",
		"symbol",
		"text",
		"textpath",
		"title",
		"tref",
		"tspan",
		"view",
		"vkern"
	]);
	var svgFilters = freeze([
		"feBlend",
		"feColorMatrix",
		"feComponentTransfer",
		"feComposite",
		"feConvolveMatrix",
		"feDiffuseLighting",
		"feDisplacementMap",
		"feDistantLight",
		"feDropShadow",
		"feFlood",
		"feFuncA",
		"feFuncB",
		"feFuncG",
		"feFuncR",
		"feGaussianBlur",
		"feImage",
		"feMerge",
		"feMergeNode",
		"feMorphology",
		"feOffset",
		"fePointLight",
		"feSpecularLighting",
		"feSpotLight",
		"feTile",
		"feTurbulence"
	]);
	var svgDisallowed = freeze([
		"animate",
		"color-profile",
		"cursor",
		"discard",
		"font-face",
		"font-face-format",
		"font-face-name",
		"font-face-src",
		"font-face-uri",
		"foreignobject",
		"hatch",
		"hatchpath",
		"mesh",
		"meshgradient",
		"meshpatch",
		"meshrow",
		"missing-glyph",
		"script",
		"set",
		"solidcolor",
		"unknown",
		"use"
	]);
	var mathMl$1 = freeze([
		"math",
		"menclose",
		"merror",
		"mfenced",
		"mfrac",
		"mglyph",
		"mi",
		"mlabeledtr",
		"mmultiscripts",
		"mn",
		"mo",
		"mover",
		"mpadded",
		"mphantom",
		"mroot",
		"mrow",
		"ms",
		"mspace",
		"msqrt",
		"mstyle",
		"msub",
		"msup",
		"msubsup",
		"mtable",
		"mtd",
		"mtext",
		"mtr",
		"munder",
		"munderover",
		"mprescripts"
	]);
	var mathMlDisallowed = freeze([
		"maction",
		"maligngroup",
		"malignmark",
		"mlongdiv",
		"mscarries",
		"mscarry",
		"msgroup",
		"mstack",
		"msline",
		"msrow",
		"semantics",
		"annotation",
		"annotation-xml",
		"mprescripts",
		"none"
	]);
	var text = freeze(["#text"]);
	var html = freeze([
		"accept",
		"action",
		"align",
		"alt",
		"autocapitalize",
		"autocomplete",
		"autopictureinpicture",
		"autoplay",
		"background",
		"bgcolor",
		"border",
		"capture",
		"cellpadding",
		"cellspacing",
		"checked",
		"cite",
		"class",
		"clear",
		"color",
		"cols",
		"colspan",
		"command",
		"commandfor",
		"controls",
		"controlslist",
		"coords",
		"crossorigin",
		"datetime",
		"decoding",
		"default",
		"dir",
		"disabled",
		"disablepictureinpicture",
		"disableremoteplayback",
		"download",
		"draggable",
		"enctype",
		"enterkeyhint",
		"exportparts",
		"face",
		"for",
		"headers",
		"height",
		"hidden",
		"high",
		"href",
		"hreflang",
		"id",
		"inert",
		"inputmode",
		"integrity",
		"ismap",
		"kind",
		"label",
		"lang",
		"list",
		"loading",
		"loop",
		"low",
		"max",
		"maxlength",
		"media",
		"method",
		"min",
		"minlength",
		"multiple",
		"muted",
		"name",
		"nonce",
		"noshade",
		"novalidate",
		"nowrap",
		"open",
		"optimum",
		"part",
		"pattern",
		"placeholder",
		"playsinline",
		"popover",
		"popovertarget",
		"popovertargetaction",
		"poster",
		"preload",
		"pubdate",
		"radiogroup",
		"readonly",
		"rel",
		"required",
		"rev",
		"reversed",
		"role",
		"rows",
		"rowspan",
		"spellcheck",
		"scope",
		"selected",
		"shape",
		"size",
		"sizes",
		"slot",
		"span",
		"srclang",
		"start",
		"src",
		"srcset",
		"step",
		"style",
		"summary",
		"tabindex",
		"title",
		"translate",
		"type",
		"usemap",
		"valign",
		"value",
		"width",
		"wrap",
		"xmlns"
	]);
	var svg = freeze([
		"accent-height",
		"accumulate",
		"additive",
		"alignment-baseline",
		"amplitude",
		"ascent",
		"attributename",
		"attributetype",
		"azimuth",
		"basefrequency",
		"baseline-shift",
		"begin",
		"bias",
		"by",
		"class",
		"clip",
		"clippathunits",
		"clip-path",
		"clip-rule",
		"color",
		"color-interpolation",
		"color-interpolation-filters",
		"color-profile",
		"color-rendering",
		"cx",
		"cy",
		"d",
		"dx",
		"dy",
		"diffuseconstant",
		"direction",
		"display",
		"divisor",
		"dominant-baseline",
		"dur",
		"edgemode",
		"elevation",
		"end",
		"exponent",
		"fill",
		"fill-opacity",
		"fill-rule",
		"filter",
		"filterunits",
		"flood-color",
		"flood-opacity",
		"font-family",
		"font-size",
		"font-size-adjust",
		"font-stretch",
		"font-style",
		"font-variant",
		"font-weight",
		"fx",
		"fy",
		"g1",
		"g2",
		"glyph-name",
		"glyphref",
		"gradientunits",
		"gradienttransform",
		"height",
		"href",
		"id",
		"image-rendering",
		"in",
		"in2",
		"intercept",
		"k",
		"k1",
		"k2",
		"k3",
		"k4",
		"kerning",
		"keypoints",
		"keysplines",
		"keytimes",
		"lang",
		"lengthadjust",
		"letter-spacing",
		"kernelmatrix",
		"kernelunitlength",
		"lighting-color",
		"local",
		"marker-end",
		"marker-mid",
		"marker-start",
		"markerheight",
		"markerunits",
		"markerwidth",
		"maskcontentunits",
		"maskunits",
		"max",
		"mask",
		"mask-type",
		"media",
		"method",
		"mode",
		"min",
		"name",
		"numoctaves",
		"offset",
		"operator",
		"opacity",
		"order",
		"orient",
		"orientation",
		"origin",
		"overflow",
		"paint-order",
		"path",
		"pathlength",
		"patterncontentunits",
		"patterntransform",
		"patternunits",
		"pointer-events",
		"points",
		"preservealpha",
		"preserveaspectratio",
		"primitiveunits",
		"r",
		"rx",
		"ry",
		"radius",
		"refx",
		"refy",
		"repeatcount",
		"repeatdur",
		"restart",
		"result",
		"rotate",
		"scale",
		"seed",
		"shape-rendering",
		"slope",
		"specularconstant",
		"specularexponent",
		"spreadmethod",
		"startoffset",
		"stddeviation",
		"stitchtiles",
		"stop-color",
		"stop-opacity",
		"stroke-dasharray",
		"stroke-dashoffset",
		"stroke-linecap",
		"stroke-linejoin",
		"stroke-miterlimit",
		"stroke-opacity",
		"stroke",
		"stroke-width",
		"style",
		"surfacescale",
		"systemlanguage",
		"tabindex",
		"tablevalues",
		"targetx",
		"targety",
		"transform",
		"transform-origin",
		"text-anchor",
		"text-decoration",
		"text-orientation",
		"text-rendering",
		"textlength",
		"type",
		"u1",
		"u2",
		"unicode",
		"values",
		"vector-effect",
		"viewbox",
		"visibility",
		"version",
		"vert-adv-y",
		"vert-origin-x",
		"vert-origin-y",
		"width",
		"word-spacing",
		"wrap",
		"writing-mode",
		"xchannelselector",
		"ychannelselector",
		"x",
		"x1",
		"x2",
		"xmlns",
		"y",
		"y1",
		"y2",
		"z",
		"zoomandpan"
	]);
	var mathMl = freeze([
		"accent",
		"accentunder",
		"align",
		"bevelled",
		"close",
		"columnalign",
		"columnlines",
		"columnspacing",
		"columnspan",
		"denomalign",
		"depth",
		"dir",
		"display",
		"displaystyle",
		"encoding",
		"fence",
		"frame",
		"height",
		"href",
		"id",
		"largeop",
		"length",
		"linethickness",
		"lquote",
		"lspace",
		"mathbackground",
		"mathcolor",
		"mathsize",
		"mathvariant",
		"maxsize",
		"minsize",
		"movablelimits",
		"notation",
		"numalign",
		"open",
		"rowalign",
		"rowlines",
		"rowspacing",
		"rowspan",
		"rspace",
		"rquote",
		"scriptlevel",
		"scriptminsize",
		"scriptsizemultiplier",
		"selection",
		"separator",
		"separators",
		"stretchy",
		"subscriptshift",
		"supscriptshift",
		"symmetric",
		"voffset",
		"width",
		"xmlns"
	]);
	var xml = freeze([
		"xlink:href",
		"xml:id",
		"xlink:title",
		"xml:space",
		"xmlns:xlink"
	]);
	var MUSTACHE_EXPR = seal(/{{[\w\W]*|^[\w\W]*}}/g);
	var ERB_EXPR = seal(/<%[\w\W]*|^[\w\W]*%>/g);
	var TMPLIT_EXPR = seal(/\${[\w\W]*/g);
	var DATA_ATTR = seal(/^data-[\-\w.\u00B7-\uFFFF]+$/);
	var ARIA_ATTR = seal(/^aria-[\-\w]+$/);
	var IS_ALLOWED_URI = seal(/^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i);
	var IS_SCRIPT_OR_DATA = seal(/^(?:\w+script|data):/i);
	var ATTR_WHITESPACE = seal(/[\u0000-\u0020\u00A0\u1680\u180E\u2000-\u2029\u205F\u3000]/g);
	var DOCTYPE_NAME = seal(/^html$/i);
	var CUSTOM_ELEMENT = seal(/^[a-z][.\w]*(-[.\w]+)+$/i);
	var ELEMENT_MARKUP_PROBE = seal(/<[/\w!]/g);
	var COMMENT_MARKUP_PROBE = seal(/<[/\w]/g);
	var FALLBACK_TAG_CLOSE = seal(/<\/no(script|embed|frames)/i);
	var SELF_CLOSING_TAG = seal(/\/>/i);
	var NODE_TYPE = {
		element: 1,
		attribute: 2,
		text: 3,
		cdataSection: 4,
		entityReference: 5,
		entityNode: 6,
		processingInstruction: 7,
		comment: 8,
		document: 9,
		documentType: 10,
		documentFragment: 11,
		notation: 12
	};
	var LITERAL_TEXT_ELEMENT_NAMES = [
		"style",
		"script",
		"xmp",
		"iframe",
		"noembed",
		"noframes",
		"plaintext",
		"noscript"
	];
	var LITERAL_TEXT_ELEMENTS = freeze(addToSet({}, LITERAL_TEXT_ELEMENT_NAMES));
	var LITERAL_TEXT_CLOSE = function() {
		const map = {};
		arrayForEach(LITERAL_TEXT_ELEMENT_NAMES, (name) => {
			map[name] = seal(new RegExp("</" + name + "(?=[\\t\\n\\f\\r />])", "i"));
		});
		return freeze(map);
	}();
	var getGlobal = function getGlobal() {
		return typeof window === "undefined" ? null : window;
	};
	var _createTrustedTypesPolicy = function _createTrustedTypesPolicy(trustedTypes, purifyHostElement) {
		if (typeof trustedTypes !== "object" || typeof trustedTypes.createPolicy !== "function") return null;
		let suffix = null;
		const ATTR_NAME = "data-tt-policy-suffix";
		if (purifyHostElement && purifyHostElement.hasAttribute(ATTR_NAME)) suffix = purifyHostElement.getAttribute(ATTR_NAME);
		const policyName = "dompurify" + (suffix ? "#" + suffix : "");
		try {
			return trustedTypes.createPolicy(policyName, {
				createHTML(html) {
					return html;
				},
				createScriptURL(scriptUrl) {
					return scriptUrl;
				}
			});
		} catch (_) {
			console.warn("TrustedTypes policy " + policyName + " could not be created.");
			return null;
		}
	};
	var _createHooksMap = function _createHooksMap() {
		return {
			afterSanitizeAttributes: [],
			afterSanitizeElements: [],
			afterSanitizeShadowDOM: [],
			beforeSanitizeAttributes: [],
			beforeSanitizeElements: [],
			beforeSanitizeShadowDOM: [],
			uponSanitizeAttribute: [],
			uponSanitizeElement: [],
			uponSanitizeShadowNode: []
		};
	};
	var _resolveSetOption = function _resolveSetOption(cfg, key, fallback, options) {
		return objectHasOwnProperty(cfg, key) && arrayIsArray(cfg[key]) ? addToSet(options.base ? clone(options.base) : {}, cfg[key], options.transform) : fallback;
	};
	var _resolveObjectOption = function _resolveObjectOption(cfg, key, makeFallback) {
		const value = objectHasOwnProperty(cfg, key) ? cfg[key] : void 0;
		return value && typeof value === "object" ? clone(value) : makeFallback();
	};
	function createDOMPurify() {
		let window = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : getGlobal();
		const DOMPurify = (root) => createDOMPurify(root);
		DOMPurify.version = "3.4.16";
		DOMPurify.removed = [];
		if (!window || !window.document || window.document.nodeType !== NODE_TYPE.document || !window.Element) {
			DOMPurify.isSupported = false;
			return DOMPurify;
		}
		let document = window.document;
		const originalDocument = document;
		const currentScript = originalDocument.currentScript;
		window.DocumentFragment;
		const HTMLTemplateElement = window.HTMLTemplateElement, Node = window.Node, Element = window.Element, NodeFilter = window.NodeFilter;
		window.NamedNodeMap === void 0 && (window.NamedNodeMap || window.MozNamedAttrMap);
		window.HTMLFormElement;
		const DOMParser = window.DOMParser, trustedTypes = window.trustedTypes;
		const ElementPrototype = Element.prototype;
		const cloneNode = lookupGetter(ElementPrototype, "cloneNode");
		const remove = lookupGetter(ElementPrototype, "remove");
		const removeAttributeNode = lookupGetter(ElementPrototype, "removeAttributeNode");
		const getNextSibling = lookupGetter(ElementPrototype, "nextSibling");
		const getChildNodes = lookupGetter(ElementPrototype, "childNodes");
		const getParentNode = lookupGetter(ElementPrototype, "parentNode");
		const getShadowRoot = lookupGetter(ElementPrototype, "shadowRoot");
		const getAttributes = lookupGetter(ElementPrototype, "attributes");
		const getNodeType = Node && Node.prototype ? lookupGetter(Node.prototype, "nodeType") : null;
		const getNodeName = Node && Node.prototype ? lookupGetter(Node.prototype, "nodeName") : null;
		const getOwnerDocument = Node && Node.prototype ? lookupGetter(Node.prototype, "ownerDocument") : null;
		const _readNodeType = function _readNodeType(node) {
			return getNodeType ? getNodeType(node) : node.nodeType;
		};
		const _readNodeName = function _readNodeName(node) {
			return getNodeName ? getNodeName(node) : node.nodeName;
		};
		if (typeof HTMLTemplateElement === "function") {
			const template = document.createElement("template");
			if (template.content && template.content.ownerDocument) document = template.content.ownerDocument;
		}
		let trustedTypesPolicy;
		let emptyHTML = "";
		let defaultTrustedTypesPolicy;
		let defaultTrustedTypesPolicyResolved = false;
		let IN_TRUSTED_TYPES_POLICY = 0;
		const _assertNotInTrustedTypesPolicy = function _assertNotInTrustedTypesPolicy() {
			if (IN_TRUSTED_TYPES_POLICY > 0) throw typeErrorCreate("A configured TRUSTED_TYPES_POLICY callback (createHTML or createScriptURL) must not call DOMPurify.sanitize, as that causes infinite recursion. Do not pass a policy whose callbacks wrap DOMPurify as TRUSTED_TYPES_POLICY; see the \"DOMPurify and Trusted Types\" section of the README.");
		};
		const _createTrustedHTML = function _createTrustedHTML(html) {
			_assertNotInTrustedTypesPolicy();
			IN_TRUSTED_TYPES_POLICY++;
			try {
				return trustedTypesPolicy.createHTML(html);
			} finally {
				IN_TRUSTED_TYPES_POLICY--;
			}
		};
		const _createTrustedScriptURL = function _createTrustedScriptURL(scriptUrl) {
			_assertNotInTrustedTypesPolicy();
			IN_TRUSTED_TYPES_POLICY++;
			try {
				return trustedTypesPolicy.createScriptURL(scriptUrl);
			} finally {
				IN_TRUSTED_TYPES_POLICY--;
			}
		};
		const _getDefaultTrustedTypesPolicy = function _getDefaultTrustedTypesPolicy() {
			if (!defaultTrustedTypesPolicyResolved) {
				defaultTrustedTypesPolicy = _createTrustedTypesPolicy(trustedTypes, currentScript);
				defaultTrustedTypesPolicyResolved = true;
			}
			return defaultTrustedTypesPolicy;
		};
		const _document = document, implementation = _document.implementation, createNodeIterator = _document.createNodeIterator, createDocumentFragment = _document.createDocumentFragment, getElementsByTagName = _document.getElementsByTagName;
		const importNode = originalDocument.importNode;
		let hooks = _createHooksMap();
		DOMPurify.isSupported = typeof entries === "function" && typeof getParentNode === "function" && implementation && implementation.createHTMLDocument !== void 0;
		const MUSTACHE_EXPR$1 = MUSTACHE_EXPR, ERB_EXPR$1 = ERB_EXPR, TMPLIT_EXPR$1 = TMPLIT_EXPR, DATA_ATTR$1 = DATA_ATTR, ARIA_ATTR$1 = ARIA_ATTR, IS_SCRIPT_OR_DATA$1 = IS_SCRIPT_OR_DATA, ATTR_WHITESPACE$1 = ATTR_WHITESPACE, CUSTOM_ELEMENT$1 = CUSTOM_ELEMENT;
		let IS_ALLOWED_URI$1 = IS_ALLOWED_URI;
		let ALLOWED_TAGS = null;
		const DEFAULT_ALLOWED_TAGS = addToSet({}, [
			...html$1,
			...svg$1,
			...svgFilters,
			...mathMl$1,
			...text
		]);
		let ALLOWED_ATTR = null;
		const DEFAULT_ALLOWED_ATTR = addToSet({}, [
			...html,
			...svg,
			...mathMl,
			...xml
		]);
		let CUSTOM_ELEMENT_HANDLING = Object.seal(create(null, {
			tagNameCheck: {
				writable: true,
				configurable: false,
				enumerable: true,
				value: null
			},
			attributeNameCheck: {
				writable: true,
				configurable: false,
				enumerable: true,
				value: null
			},
			allowCustomizedBuiltInElements: {
				writable: true,
				configurable: false,
				enumerable: true,
				value: false
			}
		}));
		let FORBID_TAGS = null;
		let FORBID_ATTR = null;
		const EXTRA_ELEMENT_HANDLING = Object.seal(create(null, {
			tagCheck: {
				writable: true,
				configurable: false,
				enumerable: true,
				value: null
			},
			attributeCheck: {
				writable: true,
				configurable: false,
				enumerable: true,
				value: null
			}
		}));
		let ALLOW_ARIA_ATTR = true;
		let ALLOW_DATA_ATTR = true;
		let ALLOW_UNKNOWN_PROTOCOLS = false;
		let ALLOW_SELF_CLOSE_IN_ATTR = true;
		let SAFE_FOR_TEMPLATES = false;
		let SAFE_FOR_XML = true;
		let WHOLE_DOCUMENT = false;
		let SET_CONFIG = false;
		let SET_CONFIG_ALLOWED_TAGS = null;
		let SET_CONFIG_ALLOWED_ATTR = null;
		let FORCE_BODY = false;
		let RETURN_DOM = false;
		let RETURN_DOM_FRAGMENT = false;
		let RETURN_TRUSTED_TYPE = false;
		let SANITIZE_DOM = true;
		let SANITIZE_NAMED_PROPS = false;
		const SANITIZE_NAMED_PROPS_PREFIX = "user-content-";
		let KEEP_CONTENT = true;
		let IN_PLACE = false;
		let USE_PROFILES = {};
		let FORBID_CONTENTS = null;
		const DEFAULT_FORBID_CONTENTS = addToSet({}, [
			"annotation-xml",
			"audio",
			"colgroup",
			"desc",
			"foreignobject",
			"head",
			"iframe",
			"math",
			"mi",
			"mn",
			"mo",
			"ms",
			"mtext",
			"noembed",
			"noframes",
			"noscript",
			"plaintext",
			"script",
			"selectedcontent",
			"style",
			"svg",
			"template",
			"thead",
			"title",
			"video",
			"xmp"
		]);
		let DATA_URI_TAGS = null;
		const DEFAULT_DATA_URI_TAGS = addToSet({}, [
			"audio",
			"video",
			"img",
			"source",
			"image",
			"track"
		]);
		let URI_SAFE_ATTRIBUTES = null;
		const DEFAULT_URI_SAFE_ATTRIBUTES = addToSet({}, [
			"alt",
			"class",
			"for",
			"id",
			"label",
			"name",
			"pattern",
			"placeholder",
			"role",
			"summary",
			"title",
			"value",
			"style",
			"xmlns"
		]);
		const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
		const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
		const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
		let NAMESPACE = HTML_NAMESPACE;
		let IS_EMPTY_INPUT = false;
		let ALLOWED_NAMESPACES = null;
		const DEFAULT_ALLOWED_NAMESPACES = addToSet({}, [
			MATHML_NAMESPACE,
			SVG_NAMESPACE,
			HTML_NAMESPACE
		], stringToString);
		const DEFAULT_MATHML_TEXT_INTEGRATION_POINTS = freeze([
			"mi",
			"mo",
			"mn",
			"ms",
			"mtext"
		]);
		let MATHML_TEXT_INTEGRATION_POINTS = addToSet({}, DEFAULT_MATHML_TEXT_INTEGRATION_POINTS);
		const DEFAULT_HTML_INTEGRATION_POINTS = freeze(["annotation-xml"]);
		let HTML_INTEGRATION_POINTS = addToSet({}, DEFAULT_HTML_INTEGRATION_POINTS);
		const COMMON_SVG_AND_HTML_ELEMENTS = addToSet({}, [
			"title",
			"style",
			"font",
			"a",
			"script"
		]);
		let PARSER_MEDIA_TYPE = null;
		const SUPPORTED_PARSER_MEDIA_TYPES = ["application/xhtml+xml", "text/html"];
		const DEFAULT_PARSER_MEDIA_TYPE = "text/html";
		let transformCaseFunc = null;
		let CONFIG = null;
		const formElement = document.createElement("form");
		const isRegexOrFunction = function isRegexOrFunction(testValue) {
			return testValue instanceof RegExp || testValue instanceof Function;
		};
		const _parseConfig = function _parseConfig() {
			let cfg = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : {};
			if (CONFIG && CONFIG === cfg) return;
			if (!cfg || typeof cfg !== "object") cfg = {};
			cfg = clone(cfg);
			PARSER_MEDIA_TYPE = SUPPORTED_PARSER_MEDIA_TYPES.indexOf(cfg.PARSER_MEDIA_TYPE) === -1 ? DEFAULT_PARSER_MEDIA_TYPE : cfg.PARSER_MEDIA_TYPE;
			transformCaseFunc = PARSER_MEDIA_TYPE === "application/xhtml+xml" ? stringToString : stringToLowerCase;
			ALLOWED_TAGS = _resolveSetOption(cfg, "ALLOWED_TAGS", DEFAULT_ALLOWED_TAGS, { transform: transformCaseFunc });
			ALLOWED_ATTR = _resolveSetOption(cfg, "ALLOWED_ATTR", DEFAULT_ALLOWED_ATTR, { transform: transformCaseFunc });
			ALLOWED_NAMESPACES = _resolveSetOption(cfg, "ALLOWED_NAMESPACES", DEFAULT_ALLOWED_NAMESPACES, { transform: stringToString });
			URI_SAFE_ATTRIBUTES = _resolveSetOption(cfg, "ADD_URI_SAFE_ATTR", DEFAULT_URI_SAFE_ATTRIBUTES, {
				transform: transformCaseFunc,
				base: DEFAULT_URI_SAFE_ATTRIBUTES
			});
			DATA_URI_TAGS = _resolveSetOption(cfg, "ADD_DATA_URI_TAGS", DEFAULT_DATA_URI_TAGS, {
				transform: transformCaseFunc,
				base: DEFAULT_DATA_URI_TAGS
			});
			FORBID_CONTENTS = _resolveSetOption(cfg, "FORBID_CONTENTS", DEFAULT_FORBID_CONTENTS, { transform: transformCaseFunc });
			FORBID_TAGS = _resolveSetOption(cfg, "FORBID_TAGS", clone({}), { transform: transformCaseFunc });
			FORBID_ATTR = _resolveSetOption(cfg, "FORBID_ATTR", clone({}), { transform: transformCaseFunc });
			USE_PROFILES = objectHasOwnProperty(cfg, "USE_PROFILES") ? cfg.USE_PROFILES && typeof cfg.USE_PROFILES === "object" ? clone(cfg.USE_PROFILES) : cfg.USE_PROFILES : false;
			ALLOW_ARIA_ATTR = cfg.ALLOW_ARIA_ATTR !== false;
			ALLOW_DATA_ATTR = cfg.ALLOW_DATA_ATTR !== false;
			ALLOW_UNKNOWN_PROTOCOLS = cfg.ALLOW_UNKNOWN_PROTOCOLS || false;
			ALLOW_SELF_CLOSE_IN_ATTR = cfg.ALLOW_SELF_CLOSE_IN_ATTR !== false;
			SAFE_FOR_TEMPLATES = cfg.SAFE_FOR_TEMPLATES || false;
			SAFE_FOR_XML = cfg.SAFE_FOR_XML !== false;
			WHOLE_DOCUMENT = cfg.WHOLE_DOCUMENT || false;
			RETURN_DOM = cfg.RETURN_DOM || false;
			RETURN_DOM_FRAGMENT = cfg.RETURN_DOM_FRAGMENT || false;
			RETURN_TRUSTED_TYPE = cfg.RETURN_TRUSTED_TYPE || false;
			FORCE_BODY = cfg.FORCE_BODY || false;
			SANITIZE_DOM = cfg.SANITIZE_DOM !== false;
			SANITIZE_NAMED_PROPS = cfg.SANITIZE_NAMED_PROPS || false;
			KEEP_CONTENT = cfg.KEEP_CONTENT !== false;
			IN_PLACE = cfg.IN_PLACE || false;
			IS_ALLOWED_URI$1 = isRegex(cfg.ALLOWED_URI_REGEXP) ? cfg.ALLOWED_URI_REGEXP : IS_ALLOWED_URI;
			NAMESPACE = typeof cfg.NAMESPACE === "string" ? cfg.NAMESPACE : HTML_NAMESPACE;
			MATHML_TEXT_INTEGRATION_POINTS = _resolveObjectOption(cfg, "MATHML_TEXT_INTEGRATION_POINTS", () => addToSet({}, DEFAULT_MATHML_TEXT_INTEGRATION_POINTS));
			HTML_INTEGRATION_POINTS = _resolveObjectOption(cfg, "HTML_INTEGRATION_POINTS", () => addToSet({}, DEFAULT_HTML_INTEGRATION_POINTS));
			const customElementHandling = _resolveObjectOption(cfg, "CUSTOM_ELEMENT_HANDLING", () => create(null));
			CUSTOM_ELEMENT_HANDLING = create(null);
			if (objectHasOwnProperty(customElementHandling, "tagNameCheck") && isRegexOrFunction(customElementHandling.tagNameCheck)) CUSTOM_ELEMENT_HANDLING.tagNameCheck = customElementHandling.tagNameCheck;
			if (objectHasOwnProperty(customElementHandling, "attributeNameCheck") && isRegexOrFunction(customElementHandling.attributeNameCheck)) CUSTOM_ELEMENT_HANDLING.attributeNameCheck = customElementHandling.attributeNameCheck;
			if (objectHasOwnProperty(customElementHandling, "allowCustomizedBuiltInElements") && typeof customElementHandling.allowCustomizedBuiltInElements === "boolean") CUSTOM_ELEMENT_HANDLING.allowCustomizedBuiltInElements = customElementHandling.allowCustomizedBuiltInElements;
			seal(CUSTOM_ELEMENT_HANDLING);
			if (SAFE_FOR_TEMPLATES) ALLOW_DATA_ATTR = false;
			if (RETURN_DOM_FRAGMENT) RETURN_DOM = true;
			if (USE_PROFILES) {
				ALLOWED_TAGS = addToSet({}, text);
				ALLOWED_ATTR = create(null);
				if (USE_PROFILES.html === true) {
					addToSet(ALLOWED_TAGS, html$1);
					addToSet(ALLOWED_ATTR, html);
				}
				if (USE_PROFILES.svg === true) {
					addToSet(ALLOWED_TAGS, svg$1);
					addToSet(ALLOWED_ATTR, svg);
					addToSet(ALLOWED_ATTR, xml);
				}
				if (USE_PROFILES.svgFilters === true) {
					addToSet(ALLOWED_TAGS, svgFilters);
					addToSet(ALLOWED_ATTR, svg);
					addToSet(ALLOWED_ATTR, xml);
				}
				if (USE_PROFILES.mathMl === true) {
					addToSet(ALLOWED_TAGS, mathMl$1);
					addToSet(ALLOWED_ATTR, mathMl);
					addToSet(ALLOWED_ATTR, xml);
				}
			}
			EXTRA_ELEMENT_HANDLING.tagCheck = null;
			EXTRA_ELEMENT_HANDLING.attributeCheck = null;
			if (objectHasOwnProperty(cfg, "ADD_TAGS")) {
				if (typeof cfg.ADD_TAGS === "function") EXTRA_ELEMENT_HANDLING.tagCheck = cfg.ADD_TAGS;
				else if (arrayIsArray(cfg.ADD_TAGS)) {
					if (ALLOWED_TAGS === DEFAULT_ALLOWED_TAGS) ALLOWED_TAGS = clone(ALLOWED_TAGS);
					addToSet(ALLOWED_TAGS, cfg.ADD_TAGS, transformCaseFunc);
				}
			}
			if (objectHasOwnProperty(cfg, "ADD_ATTR")) {
				if (typeof cfg.ADD_ATTR === "function") EXTRA_ELEMENT_HANDLING.attributeCheck = cfg.ADD_ATTR;
				else if (arrayIsArray(cfg.ADD_ATTR)) {
					if (ALLOWED_ATTR === DEFAULT_ALLOWED_ATTR) ALLOWED_ATTR = clone(ALLOWED_ATTR);
					addToSet(ALLOWED_ATTR, cfg.ADD_ATTR, transformCaseFunc);
				}
			}
			if (objectHasOwnProperty(cfg, "ADD_FORBID_CONTENTS") && arrayIsArray(cfg.ADD_FORBID_CONTENTS)) {
				if (FORBID_CONTENTS === DEFAULT_FORBID_CONTENTS) FORBID_CONTENTS = clone(FORBID_CONTENTS);
				addToSet(FORBID_CONTENTS, cfg.ADD_FORBID_CONTENTS, transformCaseFunc);
			}
			if (KEEP_CONTENT) ALLOWED_TAGS["#text"] = true;
			if (WHOLE_DOCUMENT) addToSet(ALLOWED_TAGS, [
				"html",
				"head",
				"body"
			]);
			if (ALLOWED_TAGS.table) {
				addToSet(ALLOWED_TAGS, ["tbody"]);
				delete FORBID_TAGS.tbody;
			}
			if (cfg.TRUSTED_TYPES_POLICY) {
				if (typeof cfg.TRUSTED_TYPES_POLICY.createHTML !== "function") throw typeErrorCreate("TRUSTED_TYPES_POLICY configuration option must provide a \"createHTML\" hook.");
				if (typeof cfg.TRUSTED_TYPES_POLICY.createScriptURL !== "function") throw typeErrorCreate("TRUSTED_TYPES_POLICY configuration option must provide a \"createScriptURL\" hook.");
				const previousTrustedTypesPolicy = trustedTypesPolicy;
				trustedTypesPolicy = cfg.TRUSTED_TYPES_POLICY;
				try {
					emptyHTML = _createTrustedHTML("");
				} catch (error) {
					trustedTypesPolicy = previousTrustedTypesPolicy;
					throw error;
				}
			} else if (cfg.TRUSTED_TYPES_POLICY === null) {
				trustedTypesPolicy = void 0;
				emptyHTML = "";
			} else {
				if (trustedTypesPolicy === void 0) trustedTypesPolicy = _getDefaultTrustedTypesPolicy();
				if (trustedTypesPolicy && typeof emptyHTML === "string") emptyHTML = _createTrustedHTML("");
			}
			if (freeze) freeze(cfg);
			CONFIG = cfg;
		};
		const ALL_SVG_TAGS = addToSet({}, [
			...svg$1,
			...svgFilters,
			...svgDisallowed
		]);
		const ALL_MATHML_TAGS = addToSet({}, [...mathMl$1, ...mathMlDisallowed]);
		const _checkSvgNamespace = function _checkSvgNamespace(tagName, parent, parentTagName) {
			if (parent.namespaceURI === HTML_NAMESPACE) return tagName === "svg";
			if (parent.namespaceURI === MATHML_NAMESPACE) return tagName === "svg" && (parentTagName === "annotation-xml" || MATHML_TEXT_INTEGRATION_POINTS[parentTagName]);
			return Boolean(ALL_SVG_TAGS[tagName]);
		};
		const _checkMathMlNamespace = function _checkMathMlNamespace(tagName, parent, parentTagName) {
			if (parent.namespaceURI === HTML_NAMESPACE) return tagName === "math";
			if (parent.namespaceURI === SVG_NAMESPACE) return tagName === "math" && HTML_INTEGRATION_POINTS[parentTagName];
			return Boolean(ALL_MATHML_TAGS[tagName]);
		};
		const _checkHtmlNamespace = function _checkHtmlNamespace(tagName, parent, parentTagName) {
			if (parent.namespaceURI === SVG_NAMESPACE && !HTML_INTEGRATION_POINTS[parentTagName]) return false;
			if (parent.namespaceURI === MATHML_NAMESPACE && !MATHML_TEXT_INTEGRATION_POINTS[parentTagName]) return false;
			return !ALL_MATHML_TAGS[tagName] && (COMMON_SVG_AND_HTML_ELEMENTS[tagName] || !ALL_SVG_TAGS[tagName]);
		};
		const _checkValidNamespace = function _checkValidNamespace(element) {
			let parent = getParentNode(element);
			if (!parent || !parent.tagName) parent = {
				namespaceURI: NAMESPACE,
				tagName: "template"
			};
			const tagName = stringToLowerCase(element.tagName);
			const parentTagName = stringToLowerCase(parent.tagName);
			if (!ALLOWED_NAMESPACES[element.namespaceURI]) return false;
			if (element.namespaceURI === SVG_NAMESPACE) return _checkSvgNamespace(tagName, parent, parentTagName);
			if (element.namespaceURI === MATHML_NAMESPACE) return _checkMathMlNamespace(tagName, parent, parentTagName);
			if (element.namespaceURI === HTML_NAMESPACE) return _checkHtmlNamespace(tagName, parent, parentTagName);
			if (PARSER_MEDIA_TYPE === "application/xhtml+xml" && ALLOWED_NAMESPACES[element.namespaceURI]) return true;
			return false;
		};
		const _forceRemove = function _forceRemove(node) {
			arrayPush(DOMPurify.removed, { element: node });
			try {
				getParentNode(node).removeChild(node);
			} catch (_) {
				remove(node);
				if (!getParentNode(node)) throw typeErrorCreate("a node selected for removal could not be detached from its tree and cannot be safely returned; refusing to sanitize in place");
			}
		};
		const _stripAttributeNode = function _stripAttributeNode(element, attribute, name) {
			try {
				removeAttributeNode(element, attribute);
			} catch (_) {
				try {
					element.removeAttribute(name);
				} catch (_) {}
			}
		};
		const _neutralizeRoot = function _neutralizeRoot(root) {
			_neutralizeSubtree(root);
			const childNodes = getChildNodes(root);
			if (childNodes) {
				const snapshot = [];
				arrayForEach(childNodes, (child) => {
					arrayPush(snapshot, child);
				});
				arrayForEach(snapshot, (child) => {
					try {
						remove(child);
					} catch (_) {}
				});
			}
			const attributes = getAttributes(root);
			if (attributes) for (let i = attributes.length - 1; i >= 0; --i) {
				const attribute = attributes[i];
				const name = attribute && attribute.name;
				if (typeof name === "string") _stripAttributeNode(root, attribute, name);
			}
		};
		const _removeAttribute = function _removeAttribute(name, element, attr) {
			if (!attr) try {
				attr = element.getAttributeNode(name);
			} catch (_) {
				attr = null;
			}
			arrayPush(DOMPurify.removed, {
				attribute: attr || null,
				from: element
			});
			try {
				if (attr) removeAttributeNode(element, attr);
				else element.removeAttribute(name);
			} catch (_) {
				try {
					element.removeAttribute(name);
				} catch (_) {}
			}
			if (name === "is") {
				if (RETURN_DOM || RETURN_DOM_FRAGMENT) try {
					_forceRemove(element);
				} catch (_) {}
				else try {
					element.setAttribute(name, "");
				} catch (_) {}
			}
		};
		const _stripDisallowedAttributes = function _stripDisallowedAttributes(element) {
			const attributes = getAttributes(element);
			if (!attributes) return;
			for (let i = attributes.length - 1; i >= 0; --i) {
				const attribute = attributes[i];
				const name = attribute && attribute.name;
				if (typeof name !== "string" || ALLOWED_ATTR[transformCaseFunc(name)]) continue;
				_stripAttributeNode(element, attribute, name);
			}
		};
		const _neutralizeSubtree = function _neutralizeSubtree(root) {
			const stack = [root];
			while (stack.length > 0) {
				const node = stack.pop();
				if (_readNodeType(node) === NODE_TYPE.element) _stripDisallowedAttributes(node);
				const childNodes = getChildNodes(node);
				if (childNodes) for (let i = childNodes.length - 1; i >= 0; --i) stack.push(childNodes[i]);
			}
		};
		const _isPatchLinkageAttribute = function _isPatchLinkageAttribute(lcName, lcTag) {
			if (!SAFE_FOR_XML) return false;
			if (lcName === "patchsrc") return true;
			return lcName === "for" && lcTag !== "label" && lcTag !== "output";
		};
		const _neutralizePatchLinkage = function _neutralizePatchLinkage(root) {
			if (!SAFE_FOR_XML) return;
			const stack = [root];
			while (stack.length > 0) {
				const node = stack.pop();
				const nodeType = _readNodeType(node);
				if (nodeType === NODE_TYPE.processingInstruction || nodeType === NODE_TYPE.comment && regExpTest(COMMENT_MARKUP_PROBE, node.data)) {
					try {
						remove(node);
					} catch (_) {}
					continue;
				}
				if (nodeType === NODE_TYPE.element) {
					const element = node;
					const lcTag = transformCaseFunc(_readNodeName(node));
					try {
						if (element.hasAttribute && element.hasAttribute("patchsrc")) element.removeAttribute("patchsrc");
						if (element.hasAttribute && element.hasAttribute("for") && _isPatchLinkageAttribute("for", lcTag)) element.removeAttribute("for");
					} catch (_) {}
				}
				const childNodes = getChildNodes(node);
				if (childNodes) for (let i = childNodes.length - 1; i >= 0; --i) stack.push(childNodes[i]);
			}
		};
		const _initDocument = function _initDocument(dirty) {
			let doc = null;
			let leadingWhitespace = null;
			if (FORCE_BODY) dirty = "<remove></remove>" + dirty;
			else {
				const matches = stringMatch(dirty, /^[\r\n\t ]+/);
				leadingWhitespace = matches && matches[0];
			}
			if (PARSER_MEDIA_TYPE === "application/xhtml+xml" && NAMESPACE === HTML_NAMESPACE) dirty = "<html xmlns=\"http://www.w3.org/1999/xhtml\"><head></head><body>" + dirty + "</body></html>";
			const dirtyPayload = trustedTypesPolicy ? _createTrustedHTML(dirty) : dirty;
			if (NAMESPACE === HTML_NAMESPACE) try {
				doc = new DOMParser().parseFromString(dirtyPayload, PARSER_MEDIA_TYPE);
			} catch (_) {}
			if (!doc || !doc.documentElement) {
				doc = implementation.createDocument(NAMESPACE, "template", null);
				try {
					doc.documentElement.innerHTML = IS_EMPTY_INPUT ? emptyHTML : dirtyPayload;
				} catch (_) {}
			}
			const body = doc.body || doc.documentElement;
			if (dirty && leadingWhitespace) body.insertBefore(document.createTextNode(leadingWhitespace), body.childNodes[0] || null);
			if (NAMESPACE === HTML_NAMESPACE) return getElementsByTagName.call(doc, WHOLE_DOCUMENT ? "html" : "body")[0];
			return WHOLE_DOCUMENT ? doc.documentElement : body;
		};
		const _createNodeIterator = function _createNodeIterator(root) {
			const doc = getOwnerDocument ? getOwnerDocument(root) : root.ownerDocument;
			return createNodeIterator.call(doc || root, root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_PROCESSING_INSTRUCTION | NodeFilter.SHOW_CDATA_SECTION, null);
		};
		const _stripTemplateExpressions = function _stripTemplateExpressions(value) {
			value = stringReplace(value, MUSTACHE_EXPR$1, " ");
			value = stringReplace(value, ERB_EXPR$1, " ");
			value = stringReplace(value, TMPLIT_EXPR$1, " ");
			return value;
		};
		const _scrubTemplateExpressions2 = function _scrubTemplateExpressions(node) {
			var _node$querySelectorAl;
			node.normalize();
			const doc = getOwnerDocument ? getOwnerDocument(node) : node.ownerDocument;
			const walker = createNodeIterator.call(doc || node, node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_CDATA_SECTION | NodeFilter.SHOW_PROCESSING_INSTRUCTION, null);
			let currentNode = walker.nextNode();
			while (currentNode) {
				currentNode.data = _stripTemplateExpressions(currentNode.data);
				currentNode = walker.nextNode();
			}
			const templates = (_node$querySelectorAl = node.querySelectorAll) === null || _node$querySelectorAl === void 0 ? void 0 : _node$querySelectorAl.call(node, "template");
			if (templates) arrayForEach(templates, (tmpl) => {
				if (_isDocumentFragment(tmpl.content)) _scrubTemplateExpressions2(tmpl.content);
			});
		};
		const _isClobbered = function _isClobbered(element) {
			const realTagName = getNodeName ? getNodeName(element) : null;
			if (typeof realTagName !== "string") return false;
			if (transformCaseFunc(realTagName) !== "form") return false;
			return typeof element.nodeName !== "string" || typeof element.textContent !== "string" || typeof element.removeChild !== "function" || element.attributes !== getAttributes(element) || typeof element.removeAttribute !== "function" || typeof element.removeAttributeNode !== "function" || typeof element.getAttributeNode !== "function" || typeof element.setAttribute !== "function" || typeof element.namespaceURI !== "string" || typeof element.insertBefore !== "function" || typeof element.hasChildNodes !== "function" || element.nodeType !== getNodeType(element) || element.childNodes !== getChildNodes(element);
		};
		const _isDocumentFragment = function _isDocumentFragment(value) {
			if (!getNodeType || typeof value !== "object" || value === null) return false;
			try {
				return getNodeType(value) === NODE_TYPE.documentFragment;
			} catch (_) {
				return false;
			}
		};
		const _isNode = function _isNode(value) {
			if (!getNodeType || typeof value !== "object" || value === null) return false;
			try {
				return typeof getNodeType(value) === "number";
			} catch (_) {
				return false;
			}
		};
		function _executeHooks(hooks, currentNode, data) {
			if (hooks.length === 0) return;
			arrayForEach(hooks, (hook) => {
				hook.call(DOMPurify, currentNode, data, CONFIG);
			});
		}
		const _isUnsafeNode = function _isUnsafeNode(currentNode, tagName) {
			if (SAFE_FOR_XML && currentNode.hasChildNodes() && !_isNode(currentNode.firstElementChild) && regExpTest(ELEMENT_MARKUP_PROBE, currentNode.textContent) && regExpTest(ELEMENT_MARKUP_PROBE, currentNode.innerHTML)) return true;
			if (SAFE_FOR_XML && currentNode.namespaceURI === HTML_NAMESPACE && LITERAL_TEXT_ELEMENTS[tagName] && (_isNode(currentNode.firstElementChild) || typeof currentNode.textContent === "string" && regExpTest(LITERAL_TEXT_CLOSE[tagName], currentNode.textContent))) return true;
			if (currentNode.nodeType === NODE_TYPE.processingInstruction) return true;
			if (SAFE_FOR_XML && currentNode.nodeType === NODE_TYPE.comment && regExpTest(COMMENT_MARKUP_PROBE, currentNode.data)) return true;
			return false;
		};
		const _matchesNameCheck = function _matchesNameCheck(check, name) {
			if (check instanceof RegExp) return regExpTest(check, name);
			if (check instanceof Function) {
				for (var _len = arguments.length, args = new Array(_len > 2 ? _len - 2 : 0), _key = 2; _key < _len; _key++) args[_key - 2] = arguments[_key];
				return Boolean(check(name, ...args));
			}
			return false;
		};
		const _sanitizeDisallowedNode = function _sanitizeDisallowedNode(currentNode, tagName, root) {
			if (!FORBID_TAGS[tagName] && _isBasicCustomElement(tagName) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, tagName)) return false;
			if (KEEP_CONTENT && !FORBID_CONTENTS[tagName]) {
				const parentNode = getParentNode(currentNode);
				const childNodes = getChildNodes(currentNode);
				if (childNodes && parentNode) {
					const childCount = childNodes.length;
					for (let i = childCount - 1; i >= 0; --i) {
						const hoisted = currentNode === root ? cloneNode(childNodes[i], true) : childNodes[i];
						parentNode.insertBefore(hoisted, getNextSibling(currentNode));
					}
				}
			}
			_forceRemove(currentNode);
			return true;
		};
		const _forkSharedAllowlist = function _forkSharedAllowlist(hookList, set, defaultSet, setConfigSet) {
			if (hookList.length === 0) return set;
			return set === defaultSet || set === setConfigSet ? clone(set) : set;
		};
		const _handleHookDetachedNode = function _handleHookDetachedNode(currentNode, root) {
			if (currentNode === root || getParentNode(currentNode) !== null) return false;
			if (IN_PLACE) _neutralizeSubtree(currentNode);
			return true;
		};
		const _sanitizeElements = function _sanitizeElements(currentNode, root) {
			_executeHooks(hooks.beforeSanitizeElements, currentNode, null);
			if (_handleHookDetachedNode(currentNode, root)) return true;
			if (_isClobbered(currentNode)) {
				_forceRemove(currentNode);
				return true;
			}
			const tagName = transformCaseFunc(_readNodeName(currentNode));
			ALLOWED_TAGS = _forkSharedAllowlist(hooks.uponSanitizeElement, ALLOWED_TAGS, DEFAULT_ALLOWED_TAGS, SET_CONFIG_ALLOWED_TAGS);
			_executeHooks(hooks.uponSanitizeElement, currentNode, {
				tagName,
				allowedTags: ALLOWED_TAGS
			});
			if (_handleHookDetachedNode(currentNode, root)) return true;
			if (_isUnsafeNode(currentNode, tagName)) {
				_forceRemove(currentNode);
				return true;
			}
			if (FORBID_TAGS[tagName] || !(EXTRA_ELEMENT_HANDLING.tagCheck instanceof Function && EXTRA_ELEMENT_HANDLING.tagCheck(tagName)) && !ALLOWED_TAGS[tagName]) {
				const removed = _sanitizeDisallowedNode(currentNode, tagName, root);
				if (removed === false) {
					_executeHooks(hooks.afterSanitizeElements, currentNode, null);
					if (_handleHookDetachedNode(currentNode, root)) return true;
				}
				return removed;
			}
			if (_readNodeType(currentNode) === NODE_TYPE.element && !_checkValidNamespace(currentNode)) {
				_forceRemove(currentNode);
				return true;
			}
			if ((tagName === "noscript" || tagName === "noembed" || tagName === "noframes") && regExpTest(FALLBACK_TAG_CLOSE, currentNode.innerHTML)) {
				_forceRemove(currentNode);
				return true;
			}
			if (SAFE_FOR_TEMPLATES && currentNode.nodeType === NODE_TYPE.text) {
				const content = _stripTemplateExpressions(currentNode.textContent);
				if (currentNode.textContent !== content) {
					arrayPush(DOMPurify.removed, { element: currentNode.cloneNode() });
					currentNode.textContent = content;
				}
			}
			_executeHooks(hooks.afterSanitizeElements, currentNode, null);
			return _handleHookDetachedNode(currentNode, root);
		};
		const _isValidAttribute = function _isValidAttribute(lcTag, lcName, value) {
			if (FORBID_ATTR[lcName]) return false;
			if (_isPatchLinkageAttribute(lcName, lcTag)) return false;
			if (SANITIZE_DOM && (lcName === "id" || lcName === "name") && (value in document || value in formElement)) return false;
			const nameIsPermitted = ALLOWED_ATTR[lcName] || EXTRA_ELEMENT_HANDLING.attributeCheck instanceof Function && EXTRA_ELEMENT_HANDLING.attributeCheck(lcName, lcTag);
			if (ALLOW_DATA_ATTR && regExpTest(DATA_ATTR$1, lcName)) return true;
			if (ALLOW_ARIA_ATTR && regExpTest(ARIA_ATTR$1, lcName)) return true;
			if (!nameIsPermitted) return _isBasicCustomElement(lcTag) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, lcTag) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.attributeNameCheck, lcName, lcTag) || lcName === "is" && CUSTOM_ELEMENT_HANDLING.allowCustomizedBuiltInElements && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, value);
			if (URI_SAFE_ATTRIBUTES[lcName]) return true;
			if (regExpTest(IS_ALLOWED_URI$1, stringReplace(value, ATTR_WHITESPACE$1, ""))) return true;
			if ((lcName === "src" || lcName === "xlink:href" || lcName === "href") && lcTag !== "script" && stringIndexOf(value, "data:") === 0 && DATA_URI_TAGS[lcTag]) return true;
			if (ALLOW_UNKNOWN_PROTOCOLS && !regExpTest(IS_SCRIPT_OR_DATA$1, stringReplace(value, ATTR_WHITESPACE$1, ""))) return true;
			return !value;
		};
		const RESERVED_CUSTOM_ELEMENT_NAMES = addToSet({}, [
			"annotation-xml",
			"color-profile",
			"font-face",
			"font-face-format",
			"font-face-name",
			"font-face-src",
			"font-face-uri",
			"missing-glyph"
		]);
		const _isBasicCustomElement = function _isBasicCustomElement(tagName) {
			return !RESERVED_CUSTOM_ELEMENT_NAMES[stringToLowerCase(tagName)] && regExpTest(CUSTOM_ELEMENT$1, tagName);
		};
		const _applyTrustedTypesToAttribute = function _applyTrustedTypesToAttribute(lcTag, lcName, namespaceURI, value) {
			if (trustedTypesPolicy && typeof trustedTypes === "object" && typeof trustedTypes.getAttributeType === "function" && !namespaceURI) switch (trustedTypes.getAttributeType(lcTag, lcName)) {
				case "TrustedHTML": return _createTrustedHTML(value);
				case "TrustedScriptURL": return _createTrustedScriptURL(value);
			}
			return value;
		};
		const _setAttributeValue = function _setAttributeValue(currentNode, name, namespaceURI, value) {
			try {
				if (namespaceURI) currentNode.setAttributeNS(namespaceURI, name, value);
				else currentNode.setAttribute(name, value);
				if (_isClobbered(currentNode)) {
					_forceRemove(currentNode);
					return false;
				}
				return true;
			} catch (_) {
				_removeAttribute(name, currentNode);
				return false;
			}
		};
		const _sanitizeAttributes = function _sanitizeAttributes(currentNode, root) {
			_executeHooks(hooks.beforeSanitizeAttributes, currentNode, null);
			if (_handleHookDetachedNode(currentNode, root)) return;
			const attributes = currentNode.attributes;
			if (!attributes || _isClobbered(currentNode)) return;
			ALLOWED_ATTR = _forkSharedAllowlist(hooks.uponSanitizeAttribute, ALLOWED_ATTR, DEFAULT_ALLOWED_ATTR, SET_CONFIG_ALLOWED_ATTR);
			const hookEvent = {
				attrName: "",
				attrValue: "",
				keepAttr: true,
				allowedAttributes: ALLOWED_ATTR,
				forceKeepAttr: void 0
			};
			let l = attributes.length;
			const lcTag = transformCaseFunc(currentNode.nodeName);
			while (l--) {
				const attr = attributes[l];
				const name = attr.name, namespaceURI = attr.namespaceURI, attrValue = attr.value;
				const lcName = transformCaseFunc(name);
				const initValue = attrValue;
				let value = name === "value" ? initValue : stringTrim(initValue);
				let recreatedNamedProp = false;
				hookEvent.attrName = lcName;
				hookEvent.attrValue = value;
				hookEvent.keepAttr = true;
				hookEvent.forceKeepAttr = void 0;
				_executeHooks(hooks.uponSanitizeAttribute, currentNode, hookEvent);
				value = hookEvent.attrValue;
				if (SANITIZE_NAMED_PROPS && (lcName === "id" || lcName === "name") && stringIndexOf(value, SANITIZE_NAMED_PROPS_PREFIX) !== 0) {
					_removeAttribute(name, currentNode, attr);
					value = SANITIZE_NAMED_PROPS_PREFIX + value;
					recreatedNamedProp = true;
				}
				if (SAFE_FOR_XML && regExpTest(/((--!?|])>)|<\/(style|script|title|xmp|textarea|noscript|iframe|noembed|noframes)/i, value)) {
					_removeAttribute(name, currentNode, attr);
					continue;
				}
				if (lcName === "attributename" && stringMatch(value, "href")) {
					_removeAttribute(name, currentNode, attr);
					continue;
				}
				if (hookEvent.forceKeepAttr) continue;
				if (!hookEvent.keepAttr) {
					_removeAttribute(name, currentNode, attr);
					continue;
				}
				if (!ALLOW_SELF_CLOSE_IN_ATTR && regExpTest(SELF_CLOSING_TAG, value)) {
					_removeAttribute(name, currentNode, attr);
					continue;
				}
				if (SAFE_FOR_TEMPLATES) value = _stripTemplateExpressions(value);
				if (!_isValidAttribute(lcTag, lcName, value)) {
					_removeAttribute(name, currentNode, attr);
					continue;
				}
				value = _applyTrustedTypesToAttribute(lcTag, lcName, namespaceURI, value);
				if (value !== initValue) {
					if (_setAttributeValue(currentNode, name, namespaceURI, value) && recreatedNamedProp) arrayPop(DOMPurify.removed);
				}
			}
			_executeHooks(hooks.afterSanitizeAttributes, currentNode, null);
			_handleHookDetachedNode(currentNode, root);
		};
		const _sanitizeShadowDOM2 = function _sanitizeShadowDOM(fragment) {
			let shadowNode = null;
			const shadowIterator = _createNodeIterator(fragment);
			_executeHooks(hooks.beforeSanitizeShadowDOM, fragment, null);
			while (shadowNode = shadowIterator.nextNode()) {
				_executeHooks(hooks.uponSanitizeShadowNode, shadowNode, null);
				_sanitizeElements(shadowNode, fragment);
				_sanitizeAttributes(shadowNode, fragment);
				if (_isDocumentFragment(shadowNode.content)) _sanitizeShadowDOM2(shadowNode.content);
				if (_readNodeType(shadowNode) === NODE_TYPE.element) {
					const innerSr = getShadowRoot(shadowNode);
					if (_isDocumentFragment(innerSr)) {
						_sanitizeAttachedShadowRoots(innerSr);
						_sanitizeShadowDOM2(innerSr);
					}
				}
			}
			_executeHooks(hooks.afterSanitizeShadowDOM, fragment, null);
		};
		const _sanitizeAttachedShadowRoots = function _sanitizeAttachedShadowRoots(root) {
			const stack = [{
				node: root,
				shadow: null
			}];
			while (stack.length > 0) {
				const item = stack.pop();
				if (item.shadow) {
					_sanitizeShadowDOM2(item.shadow);
					continue;
				}
				const node = item.node;
				const isElement = _readNodeType(node) === NODE_TYPE.element;
				const childNodes = getChildNodes(node);
				if (childNodes) for (let i = childNodes.length - 1; i >= 0; --i) stack.push({
					node: childNodes[i],
					shadow: null
				});
				if (isElement) {
					const rootName = getNodeName ? getNodeName(node) : null;
					if (typeof rootName === "string" && transformCaseFunc(rootName) === "template") {
						const content = node.content;
						if (_isDocumentFragment(content)) stack.push({
							node: content,
							shadow: null
						});
					}
				}
				if (isElement) {
					const sr = getShadowRoot(node);
					if (_isDocumentFragment(sr)) stack.push({
						node: null,
						shadow: sr
					}, {
						node: sr,
						shadow: null
					});
				}
			}
		};
		DOMPurify.sanitize = function(dirty) {
			let cfg = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : {};
			let body = null;
			let importedNode = null;
			let currentNode = null;
			let returnNode = null;
			IS_EMPTY_INPUT = !dirty;
			if (IS_EMPTY_INPUT) dirty = "<!-->";
			if (typeof dirty !== "string" && !_isNode(dirty)) {
				dirty = stringifyValue(dirty);
				if (typeof dirty !== "string") throw typeErrorCreate("dirty is not a string, aborting");
			}
			if (!DOMPurify.isSupported) return dirty;
			if (SET_CONFIG) {
				ALLOWED_TAGS = SET_CONFIG_ALLOWED_TAGS;
				ALLOWED_ATTR = SET_CONFIG_ALLOWED_ATTR;
			} else _parseConfig(cfg);
			if (hooks.uponSanitizeElement.length > 0 || hooks.uponSanitizeAttribute.length > 0) ALLOWED_TAGS = clone(ALLOWED_TAGS);
			if (hooks.uponSanitizeAttribute.length > 0) ALLOWED_ATTR = clone(ALLOWED_ATTR);
			DOMPurify.removed = [];
			const inPlace = IN_PLACE && typeof dirty !== "string" && _isNode(dirty);
			if (inPlace) {
				_neutralizePatchLinkage(dirty);
				const nn = _readNodeName(dirty);
				if (typeof nn === "string") {
					const tagName = transformCaseFunc(nn);
					if (!ALLOWED_TAGS[tagName] || FORBID_TAGS[tagName]) {
						_neutralizeRoot(dirty);
						throw typeErrorCreate("root node is forbidden and cannot be sanitized in-place");
					}
				}
				if (_isClobbered(dirty)) {
					_neutralizeRoot(dirty);
					throw typeErrorCreate("root node is clobbered and cannot be sanitized in-place");
				}
				try {
					_sanitizeAttachedShadowRoots(dirty);
				} catch (error) {
					_neutralizeRoot(dirty);
					throw error;
				}
			} else if (_isNode(dirty)) {
				body = _initDocument("<!---->");
				importedNode = body.ownerDocument.importNode(dirty, true);
				if (importedNode.nodeType === NODE_TYPE.element && importedNode.nodeName === "BODY") body = importedNode;
				else if (importedNode.nodeName === "HTML") body = importedNode;
				else body.appendChild(importedNode);
				_sanitizeAttachedShadowRoots(body);
			} else {
				if (!RETURN_DOM && !SAFE_FOR_TEMPLATES && !WHOLE_DOCUMENT && dirty.indexOf("<") === -1) return trustedTypesPolicy && RETURN_TRUSTED_TYPE ? _createTrustedHTML(dirty) : dirty;
				body = _initDocument(dirty);
				if (!body) return RETURN_DOM ? null : RETURN_TRUSTED_TYPE ? emptyHTML : "";
			}
			if (body && FORCE_BODY) _forceRemove(body.firstChild);
			const walkRoot = inPlace ? dirty : body;
			try {
				const nodeIterator = _createNodeIterator(walkRoot);
				while (currentNode = nodeIterator.nextNode()) {
					_sanitizeElements(currentNode, walkRoot);
					_sanitizeAttributes(currentNode, walkRoot);
					if (_isDocumentFragment(currentNode.content)) _sanitizeShadowDOM2(currentNode.content);
				}
			} catch (error) {
				if (inPlace) {
					_neutralizeRoot(dirty);
					arrayForEach(DOMPurify.removed, (entry) => {
						if (entry.element) _neutralizeSubtree(entry.element);
					});
				}
				throw error;
			}
			if (inPlace) {
				let rootWasRemoved = false;
				arrayForEach(DOMPurify.removed, (entry) => {
					if (entry.element) {
						if (entry.element === dirty) rootWasRemoved = true;
						_neutralizeSubtree(entry.element);
					}
				});
				if (rootWasRemoved) throw typeErrorCreate("a node selected for removal could not be safely returned; refusing to sanitize in place");
				if (SAFE_FOR_TEMPLATES) _scrubTemplateExpressions2(dirty);
				return dirty;
			}
			if (RETURN_DOM) {
				if (SAFE_FOR_TEMPLATES) _scrubTemplateExpressions2(body);
				if (RETURN_DOM_FRAGMENT) {
					returnNode = createDocumentFragment.call(body.ownerDocument);
					while (body.firstChild) returnNode.appendChild(body.firstChild);
				} else returnNode = body;
				if (ALLOWED_ATTR.shadowroot || ALLOWED_ATTR.shadowrootmode) returnNode = importNode.call(originalDocument, returnNode, true);
				return returnNode;
			}
			let serializedHTML = WHOLE_DOCUMENT ? body.outerHTML : body.innerHTML;
			if (WHOLE_DOCUMENT && ALLOWED_TAGS["!doctype"] && body.ownerDocument && body.ownerDocument.doctype && body.ownerDocument.doctype.name && regExpTest(DOCTYPE_NAME, body.ownerDocument.doctype.name)) serializedHTML = "<!DOCTYPE " + body.ownerDocument.doctype.name + ">\n" + serializedHTML;
			if (SAFE_FOR_TEMPLATES) serializedHTML = _stripTemplateExpressions(serializedHTML);
			return trustedTypesPolicy && RETURN_TRUSTED_TYPE ? _createTrustedHTML(serializedHTML) : serializedHTML;
		};
		DOMPurify.setConfig = function() {
			let cfg = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : {};
			_parseConfig(cfg);
			SET_CONFIG = true;
			SET_CONFIG_ALLOWED_TAGS = ALLOWED_TAGS;
			SET_CONFIG_ALLOWED_ATTR = ALLOWED_ATTR;
		};
		DOMPurify.clearConfig = function() {
			CONFIG = null;
			SET_CONFIG = false;
			SET_CONFIG_ALLOWED_TAGS = null;
			SET_CONFIG_ALLOWED_ATTR = null;
			trustedTypesPolicy = defaultTrustedTypesPolicy;
			emptyHTML = "";
		};
		DOMPurify.isValidAttribute = function(tag, attr, value) {
			if (!CONFIG) _parseConfig({});
			const lcTag = transformCaseFunc(tag);
			const lcName = transformCaseFunc(attr);
			return _isValidAttribute(lcTag, lcName, value);
		};
		DOMPurify.addHook = function(entryPoint, hookFunction) {
			if (typeof hookFunction !== "function") return;
			if (!objectHasOwnProperty(hooks, entryPoint)) return;
			arrayPush(hooks[entryPoint], hookFunction);
		};
		DOMPurify.removeHook = function(entryPoint, hookFunction) {
			if (!objectHasOwnProperty(hooks, entryPoint)) return;
			if (hookFunction !== void 0) {
				const index = arrayLastIndexOf(hooks[entryPoint], hookFunction);
				return index === -1 ? void 0 : arraySplice(hooks[entryPoint], index, 1)[0];
			}
			return arrayPop(hooks[entryPoint]);
		};
		DOMPurify.removeHooks = function(entryPoint) {
			if (!objectHasOwnProperty(hooks, entryPoint)) return;
			hooks[entryPoint] = [];
		};
		DOMPurify.removeAllHooks = function() {
			hooks = _createHooksMap();
		};
		return DOMPurify;
	}
	var purify_default = createDOMPurify();
	var forbiddenTags = [
		"script",
		"style",
		"link",
		"meta",
		"base",
		"iframe",
		"object",
		"embed",
		"form",
		"input",
		"textarea",
		"select",
		"option",
		"button"
	];
	var forbiddenTagSet = new Set(forbiddenTags);
	var forbiddenAttributes = [
		"style",
		"srcdoc",
		"srcset",
		"formaction",
		"contenteditable",
		"ping"
	];
	var LOCAL_FRAGMENT_RE = /^#[\w:.-]+$/;
	var fragmentPurifier = null;
	var inPlacePurifier = null;
	function getFragmentPurifier() {
		if (!fragmentPurifier) {
			fragmentPurifier = purify_default(window);
			fragmentPurifier.setConfig({
				RETURN_DOM_FRAGMENT: true,
				FORBID_TAGS: forbiddenTags,
				ADD_FORBID_CONTENTS: forbiddenTags,
				FORBID_ATTR: forbiddenAttributes,
				ADD_TAGS: ["use"]
			});
		}
		return fragmentPurifier;
	}
	function getInPlacePurifier() {
		if (!inPlacePurifier) {
			inPlacePurifier = purify_default(window);
			inPlacePurifier.setConfig({
				IN_PLACE: true,
				FORBID_TAGS: forbiddenTags,
				ADD_FORBID_CONTENTS: forbiddenTags,
				FORBID_ATTR: forbiddenAttributes,
				ADD_TAGS: ["use"]
			});
		}
		return inPlacePurifier;
	}
	function applyNodeSeekSanitizePolicy(imported, options = {}) {
		const keepCommentMenu = Boolean(options.keepCommentMenu);
		const deferImages = Boolean(options.deferImages);
		const descendants = imported.querySelectorAll("*");
		for (let i = -1; i < descendants.length; i += 1) {
			const node = i < 0 ? imported : descendants[i];
			if (i >= 0 && !keepCommentMenu && (node.classList.contains("comment-menu") || node.classList.contains("comment-actions"))) {
				node.remove();
				continue;
			}
			const tag = node.localName;
			let deferredImgSrc = null;
			let hasAnchorLink = false;
			if (node.hasAttributes()) {
				const attrs = node.attributes;
				for (let j = attrs.length - 1; j >= 0; j -= 1) {
					const attr = attrs[j];
					const name = attr.name;
					if (name.startsWith("data-xns-")) {
						node.removeAttribute(name);
						continue;
					}
					if (i >= 0 && name === "id") {
						node.removeAttribute("id");
						continue;
					}
					if (name === "href" || name === "src" || name === "poster" || name === "xlink:href") {
						const value = attr.value;
						const trimmed = value.trim();
						const localFragment = LOCAL_FRAGMENT_RE.test(trimmed);
						const safeValue = tag === "use" ? localFragment ? trimmed : null : name === "xlink:href" && localFragment ? trimmed : getSafeUrlAttribute(name === "poster" ? "src" : name === "xlink:href" ? "href" : name, value);
						if (!safeValue) node.removeAttribute(name);
						else if (deferImages && tag === "img" && name === "src") {
							deferredImgSrc = safeValue;
							node.removeAttribute(name);
						} else {
							if (safeValue !== value) node.setAttribute(name, safeValue);
							if (tag === "a" && (name === "href" || name === "xlink:href")) hasAnchorLink = true;
						}
					}
				}
			}
			if (deferredImgSrc !== null) node.setAttribute("data-xns-deferred-src", deferredImgSrc);
			if (hasAnchorLink) {
				node.setAttribute("target", "_blank");
				node.setAttribute("rel", "noopener noreferrer");
			}
			if (tag === "img") {
				node.setAttribute("loading", "lazy");
				node.setAttribute("decoding", "async");
				node.setAttribute("referrerpolicy", "origin");
			}
		}
	}
	function sanitizeDetachedCommentList(list) {
		if (!list || forbiddenTagSet.has(list.localName.toLowerCase())) return;
		getInPlacePurifier().sanitize(list);
	}
	function sanitizeImportedNode(sourceNode, options = {}) {
		if (!sourceNode || forbiddenTagSet.has(sourceNode.localName.toLowerCase())) return null;
		const imported = getFragmentPurifier().sanitize(sourceNode).firstElementChild;
		if (!imported) return null;
		applyNodeSeekSanitizePolicy(imported, options);
		return document.adoptNode(imported);
	}
	function createContentParser({ documentObj, qs, qsa, parseSameOriginUrl, getPostInfo, safePositiveInt, getFloor, getCommentId, getAuthorName, getPostContent, getCurrentUserUid }) {
		const ssrCommentIndexes = new WeakMap();
		function findDirectCommentParts(item) {
			let meta = null;
			let content = null;
			let menu = null;
			for (let child = item.firstElementChild; child; child = child.nextElementSibling) {
				const cls = child.classList;
				if (!meta && cls.contains("nsk-content-meta-info")) meta = child;
				else if (!content && cls.contains("post-content")) content = child;
				else if (!menu && (cls.contains("comment-menu") || cls.contains("comment-actions"))) menu = child;
			}
			return {
				meta,
				content,
				menu
			};
		}
		function extractReplyMetadata(item, postId, directContent) {
			const firstChild = (directContent !== void 0 ? directContent || getPostContent(item) : getPostContent(item))?.firstElementChild;
			const firstParagraph = firstChild && firstChild.localName === "p" ? firstChild : null;
			if (!firstParagraph) return null;
			const firstText = firstParagraph.textContent?.trim() || "";
			if (firstText.charCodeAt(0) !== 64) return null;
			const match = /^@([^\s]+)\s+#([1-9]\d*)/.exec(firstText);
			if (!match) return null;
			const targetFloor = safePositiveInt(match[2]);
			if (targetFloor === null) return null;
			const links = firstParagraph.getElementsByTagName("a");
			let floorLink = null;
			for (let i = 0; i < links.length; i += 1) if (/^#\d+$/.test((links[i].textContent || "").trim())) {
				floorLink = links[i];
				break;
			}
			if (floorLink) {
				const linkedUrl = parseSameOriginUrl(floorLink.getAttribute("href") || "");
				const linkedInfo = linkedUrl ? getPostInfo(linkedUrl.href) : null;
				if (linkedInfo && linkedInfo.postId !== String(postId)) return null;
			}
			return {
				targetFloor,
				targetUser: match[1].slice(0, 80)
			};
		}
		const PINNED_META_SELECTOR = ".hot-badge, .pined-comment-badge, [title=\"置顶\"], [title*=\"HOT\"], [class*=\"hot\"]";
		function isPinnedComment(item, directMeta) {
			if (directMeta !== void 0) return Boolean(directMeta && directMeta.querySelector(PINNED_META_SELECTOR));
			return Boolean(qs(item, ".nsk-content-meta-info .hot-badge, .nsk-content-meta-info .pined-comment-badge, .nsk-content-meta-info [title=\"置顶\"], .nsk-content-meta-info [title*=\"HOT\"], .nsk-content-meta-info [class*=\"hot\"]"));
		}
		function hasOwnEditOption(item, directMenu) {
			if (directMenu !== void 0) {
				if (!directMenu) return false;
				for (let child = directMenu.firstElementChild; child; child = child.nextElementSibling) if (child.classList.contains("menu-item") && (child.textContent || "").trim() === "编辑" && !child.getAttribute("data-xns-action")) return true;
				return false;
			}
			if (!item?.querySelector) return false;
			return qsa(item, ":scope > .comment-menu > .menu-item, :scope > .comment-actions > .menu-item").some((el) => (el.textContent || "").trim() === "编辑" && !el.getAttribute("data-xns-action"));
		}
		function extractAuthorInfo(item, directMeta) {
			if (directMeta) {
				const links = directMeta.getElementsByTagName("a");
				let authorLink = null;
				let uid = null;
				for (let i = 0; i < links.length; i += 1) {
					const link = links[i];
					const href = link.getAttribute("href") || "";
					const isAuthor = link.classList.contains("author-name");
					const spaceIdx = href.indexOf("/space/");
					if (!authorLink && (isAuthor || spaceIdx >= 0)) authorLink = link;
					if (uid === null && spaceIdx >= 0) {
						const match = /\/space\/(\d+)/.exec(href);
						if (match) uid = match[1];
					}
					if (authorLink && uid !== null) break;
				}
				const profileName = authorLink?.textContent?.trim();
				if (profileName) return {
					author: profileName.slice(0, 80),
					authorUid: uid
				};
				const imgs = directMeta.getElementsByTagName("img");
				for (let i = 0; i < imgs.length; i += 1) {
					const alt = imgs[i].getAttribute("alt")?.trim();
					if (alt) return {
						author: alt.slice(0, 80),
						authorUid: uid
					};
				}
				return {
					author: "该用户",
					authorUid: uid
				};
			}
			return {
				author: getAuthorName(item),
				authorUid: getCommentAuthorUid(item)
			};
		}
		function getCommentAuthorUid(item) {
			try {
				const match = (qs(item, ".nsk-content-meta-info a[href*=\"/space/\"], .author-name, a[href*=\"/space/\"]")?.getAttribute("href") || "").match(/\/space\/(\d+)/);
				return match ? match[1] : null;
			} catch {
				return null;
			}
		}
		function getStateUserUid(state) {
			const user = state?.user;
			const value = user && (user.id ?? user.uid ?? user.userId ?? user.memberId ?? user.member_id);
			return value === void 0 || value === null ? null : String(value);
		}
		function getCommentRecord(item, postId, page, index, current, options = {}) {
			const floor = getFloor(item);
			if (floor === null) return null;
			const node = current ? item : sanitizeImportedNode(item, {
				keepCommentMenu: options.keepCommentMenu,
				deferImages: true
			});
			if (!node) return null;
			const commentId = getCommentId(item);
			const currentUserUid = (typeof options.getCurrentUserUid === "function" ? options.getCurrentUserUid() : getCurrentUserUid()) || getStateUserUid(options.state);
			const { meta, content, menu } = findDirectCommentParts(item);
			const { author, authorUid } = extractAuthorInfo(item, meta);
			return {
				floor,
				page,
				postId,
				index,
				current,
				isMine: hasOwnEditOption(item, menu) || currentUserUid !== null && (authorUid ?? getCommentAuthorUid(item)) === currentUserUid,
				pinned: isPinnedComment(item, meta),
				author,
				reply: extractReplyMetadata(item, postId, content),
				counts: commentId !== null && options.state ? getSsrCommentCounts(options.state, commentId) : null,
				markdown: commentId !== null && options.state ? getSsrCommentMarkdown(options.state, commentId) : null,
				node: current ? node : null,
				html: current ? null : node.outerHTML,
				parent: null,
				children: []
			};
		}
		function collectDetachedPageRecords(root, postId, page, options = {}) {
			const list = findCommentList(root);
			if (!list) return [];
			const rawItems = [];
			for (let child = list.firstElementChild; child; child = child.nextElementSibling) if (child.matches?.(SELECTORS.commentItem)) rawItems.push(child);
			if (rawItems.length === 0) return [];
			const currentUserUid = (typeof options.getCurrentUserUid === "function" ? options.getCurrentUserUid() : getCurrentUserUid()) || getStateUserUid(options.state);
			const metaList = [];
			for (let index = 0; index < rawItems.length; index += 1) {
				const item = rawItems[index];
				const floor = getFloor(item);
				if (floor === null) continue;
				const commentId = getCommentId(item);
				const { meta, content, menu } = findDirectCommentParts(item);
				const { author, authorUid } = extractAuthorInfo(item, meta);
				metaList.push({
					item,
					floor,
					index,
					isMine: hasOwnEditOption(item, menu) || currentUserUid !== null && (authorUid ?? getCommentAuthorUid(item)) === currentUserUid,
					pinned: isPinnedComment(item, meta),
					author,
					reply: extractReplyMetadata(item, postId, content),
					counts: commentId !== null && options.state ? getSsrCommentCounts(options.state, commentId) : null,
					markdown: commentId !== null && options.state ? getSsrCommentMarkdown(options.state, commentId) : null
				});
			}
			if (metaList.length === 0) return [];
			sanitizeDetachedCommentList(list);
			const sanitizeOptions = {
				keepCommentMenu: options.keepCommentMenu,
				deferImages: true
			};
			const records = [];
			for (let i = 0; i < metaList.length; i += 1) {
				const m = metaList[i];
				if (m.item.parentNode !== list) continue;
				applyNodeSeekSanitizePolicy(m.item, sanitizeOptions);
				records.push({
					floor: m.floor,
					page,
					postId,
					index: m.index,
					current: false,
					isMine: m.isMine,
					pinned: m.pinned,
					author: m.author,
					reply: m.reply,
					counts: m.counts,
					markdown: m.markdown,
					node: null,
					html: m.item.outerHTML,
					parent: null,
					children: []
				});
			}
			return records;
		}
		let scratchTemplate = null;
		function materializeCommentNode(record) {
			if (record?.node) return record.node;
			if (typeof record?.html !== "string" || !record.html) return null;
			if (!scratchTemplate) scratchTemplate = documentObj.createElement("template");
			scratchTemplate.innerHTML = record.html;
			const node = scratchTemplate.content.firstElementChild || null;
			if (node) node.remove();
			record.node = node;
			if (node && record.html.includes("data-xns-deferred-src")) restoreDeferredImageSources(node);
			return node;
		}
		function restoreDeferredImageSources(root) {
			if (!root) return;
			if (root.localName === "img") {
				const source = root.getAttribute("data-xns-deferred-src");
				if (source !== null) {
					if (source && !root.getAttribute("src")) root.setAttribute("src", source);
					root.removeAttribute("data-xns-deferred-src");
				}
			}
			const images = root.getElementsByTagName("img");
			for (let i = 0; i < images.length; i += 1) {
				const image = images[i];
				const source = image.getAttribute("data-xns-deferred-src");
				if (source === null) continue;
				if (source && !image.getAttribute("src")) image.setAttribute("src", source);
				image.removeAttribute("data-xns-deferred-src");
			}
		}
		function releaseCommentNode(record) {
			if (record && !record.current) record.node = null;
		}
		function releaseCommentHtml(record) {
			if (record && !record.current && record.node) record.html = null;
		}
		function getSsrCommentEntry(stateValue, commentId) {
			if (!stateValue || typeof stateValue !== "object") return null;
			let index = ssrCommentIndexes.get(stateValue);
			if (!index) {
				const built = new Map();
				const comments = stateValue?.postData?.comments;
				if (Array.isArray(comments)) comments.forEach((item) => {
					if (item?.commentId !== void 0 && item?.commentId !== null && !built.has(String(item.commentId))) built.set(String(item.commentId), item);
				});
				index = built;
				ssrCommentIndexes.set(stateValue, index);
			}
			return index.get(String(commentId)) || null;
		}
		function getSsrCommentCounts(stateValue, commentId) {
			const comment = getSsrCommentEntry(stateValue, commentId);
			if (!comment) return null;
			return {
				like: safeCount(comment.upvoteCount),
				chicken: safeCount(comment.likeCount),
				dislike: safeCount(comment.dislikeCount),
				liked: Boolean(comment.upvoted),
				chickened: Boolean(comment.liked),
				disliked: Boolean(comment.disliked)
			};
		}
		function getSsrCommentMarkdown(stateValue, commentId) {
			const comment = getSsrCommentEntry(stateValue, commentId);
			return typeof comment?.markdown === "string" ? comment.markdown : null;
		}
		return Object.freeze({
			sanitizeImportedNode,
			extractReplyMetadata,
			isPinnedComment,
			hasOwnEditOption,
			getCommentAuthorUid,
			getCommentRecord,
			collectDetachedPageRecords,
			materializeCommentNode,
			releaseCommentNode,
			releaseCommentHtml,
			getSsrCommentCounts
		});
	}
	var { collectDetachedPageRecords, getCommentRecord, getSsrCommentCounts, materializeCommentNode, releaseCommentNode } = createContentParser({
		documentObj: document,
		qs,
		qsa,
		parseSameOriginUrl,
		getPostInfo,
		safePositiveInt,
		getFloor,
		getCommentId,
		getAuthorName,
		getPostContent,
		getCurrentUserUid
	});
	function createPaginationService({ windowObj, qsa, parseSameOriginUrl, getPostInfo }) {
		function getPaginationLinks(root) {
			const preferred = qsa(root, ".nsk-pager a[href], a.pager-pos[href]");
			return preferred.length ? preferred : qsa(root, "a[href]");
		}
		function getPageNumbers(root, postId) {
			const pages = new Set();
			const baseUrl = typeof root?.baseURI === "string" && /^https?:/.test(root.baseURI) ? root.baseURI : windowObj.location.href;
			getPaginationLinks(root).forEach((link) => {
				const url = parseSameOriginUrl(link.getAttribute("href") || "", baseUrl);
				const info = url ? getPostInfo(url.href) : null;
				if (info?.postId === String(postId)) pages.add(info.page);
			});
			return pages;
		}
		return Object.freeze({ getPageNumbers });
	}
	var { getPageNumbers } = createPaginationService({
		windowObj: window,
		qsa,
		parseSameOriginUrl,
		getPostInfo
	});
	function createPageLoader({ windowObj, maxPage, getMaxPage, concurrency, requestGapMs, fetchHtml, parseHtml, getPageNumbers, collectDetachedPageRecords, getDocState, getCurrentUserUid, buildPostUrl }) {
		function createRequestGate(gapMs) {
			const cooldownGap = Number.isFinite(Number(gapMs)) ? Math.max(0, Number(gapMs)) : 0;
			let currentGap = cooldownGap;
			let successStreak = 0;
			let queue = Promise.resolve();
			let nextStartAt = 0;
			async function waitForRequestSlot() {
				const previous = queue;
				let release;
				queue = new Promise((resolve) => {
					release = resolve;
				});
				await previous;
				const delay = Math.max(0, nextStartAt - Date.now());
				if (delay) await new Promise((resolve) => windowObj.setTimeout(resolve, delay));
				nextStartAt = Date.now() + currentGap;
				release?.();
			}
			function observeResponse(status) {
				if (status === 429 || status >= 500) {
					currentGap = Math.min(1e3, Math.max(cooldownGap, currentGap ? currentGap * 2 : cooldownGap));
					successStreak = 0;
					return;
				}
				if (status >= 200 && status < 300) {
					successStreak += 1;
					if (successStreak >= 8 && currentGap > 0) {
						currentGap = Math.max(cooldownGap, currentGap - 25);
						successStreak = 0;
					}
				}
			}
			return Object.freeze({
				waitForRequestSlot,
				observeResponse
			});
		}
		function collectPageRecords(info, root, page) {
			const state = getDocState(root);
			return collectDetachedPageRecords(root, info.postId, page, {
				keepCommentMenu: true,
				state,
				getCurrentUserUid
			});
		}
		async function fetchPostPages(info, firstDocument, options = {}) {
			const pageLimit = Math.min(maxPage, Math.max(1, Number(options.pageLimit) || Number(getMaxPage?.()) || maxPage));
			const noStore = options.noStore !== false;
			const pageDocs = options.retainDocuments !== false ? new Map([[info.page, firstDocument]]) : null;
			const normalizePages = (values) => Array.from(new Set((Array.isArray(values) ? values : []).map((page) => Number(page)).filter((page) => Number.isInteger(page) && page >= 1 && page <= pageLimit)));
			const onlyPages = Array.isArray(options.onlyPages) ? normalizePages(options.onlyPages) : null;
			const loadedPages = new Set([info.page, ...normalizePages(options.initialLoadedPages)]);
			const failedPages = new Set(normalizePages(options.initialFailedPages));
			const challengePages = new Set(normalizePages(options.initialChallengePages));
			const countedLoadedPages = () => Array.from(loadedPages).filter((page) => page >= 1 && page <= pageLimit).length;
			const pages = new Set([info.page]);
			const discovered = getPageNumbers(firstDocument, info.postId);
			let totalPages = discovered.size ? Math.max(...discovered, info.page) : info.page;
			let truncated = totalPages > pageLimit;
			if (onlyPages) onlyPages.forEach((page) => pages.add(page));
			else {
				discovered.forEach((page) => {
					if (page <= pageLimit) pages.add(page);
				});
				const maxSeed = truncated ? pageLimit : Math.min(pageLimit, Math.max(...pages));
				for (let page = 1; page <= maxSeed; page += 1) pages.add(page);
			}
			pages.delete(info.page);
			const progressState = () => ({
				loadedPages: countedLoadedPages(),
				failedPages: [...failedPages].sort((a, b) => a - b),
				challengePages: [...challengePages].sort((a, b) => a - b),
				truncated,
				totalPages,
				pageLimit
			});
			const pending = Array.from(pages).sort((a, b) => a - b);
			const requestGate = createRequestGate(options.requestGapMs ?? requestGapMs);
			const isCancelled = () => Boolean(options.signal?.aborted || options.isAborted?.());
			options.onPageLoaded?.(info.page, firstDocument, progressState());
			const worker = async () => {
				while (pending.length) {
					if (isCancelled()) return;
					const page = pending.shift();
					if (page === void 0 || loadedPages.has(page)) continue;
					try {
						const response = await fetchHtml(buildPostUrl(info.postId, page), {
							noStore,
							allowCache: options.allowCache === true,
							signal: options.signal,
							beforeRequest: requestGate.waitForRequestSlot,
							onResponse: requestGate.observeResponse
						});
						const parsed = parseHtml(response.html, response.url);
						loadedPages.add(page);
						failedPages.delete(page);
						challengePages.delete(page);
						if (pageDocs) pageDocs.set(page, parsed);
						options.onPageLoaded?.(page, parsed, progressState());
						if (!onlyPages) getPageNumbers(parsed, info.postId).forEach((foundPage) => {
							if (foundPage <= pageLimit && !pages.has(foundPage) && foundPage !== info.page) {
								pages.add(foundPage);
								pending.push(foundPage);
							}
							if (foundPage > totalPages) {
								totalPages = foundPage;
								truncated = totalPages > pageLimit;
							}
						});
					} catch (error) {
						if (isCancelled() || isAbortError(error)) return;
						const code = error?.code;
						failedPages.add(page);
						if (code === "CLOUDFLARE_CHALLENGE") challengePages.add(page);
						else challengePages.delete(page);
						options.onPageFailed?.(page, progressState());
					}
				}
			};
			const workerCount = Math.min(concurrency, Math.max(1, pending.length));
			await Promise.all(Array.from({ length: workerCount }, () => worker()));
			return {
				pageDocs,
				loadedPages: countedLoadedPages(),
				failedPages: [...failedPages].sort((a, b) => a - b),
				challengePages: [...challengePages].sort((a, b) => a - b),
				truncated,
				totalPages,
				pageLimit
			};
		}
		async function loadPreviewRecords(info, firstDocument, options = {}) {
			const initialRecords = Array.isArray(options.initialRecords) ? options.initialRecords : null;
			const merger = createRecordMerger(initialRecords);
			const { loadedPages, failedPages, challengePages, truncated, totalPages, pageLimit } = await fetchPostPages(info, firstDocument, {
				...options,
				retainDocuments: false,
				onPageLoaded: (page, root, progress) => {
					if (initialRecords && page === info.page) return;
					merger.add(collectPageRecords(info, root, page));
					options.onRecordsLoaded?.({
						records: merger.records,
						...progress,
						page,
						loading: true
					});
				},
				onPageFailed: (page, progress) => {
					options.onPageFailed?.(page, progress);
					options.onRecordsLoaded?.({
						records: merger.records,
						...progress,
						page,
						loading: true
					});
				}
			});
			return {
				records: merger.records,
				loadedPages,
				failedPages,
				challengePages,
				truncated,
				totalPages,
				pageLimit
			};
		}
		return Object.freeze({
			collectPageRecords,
			fetchPostPages,
			loadPreviewRecords
		});
	}
	var { collectPageRecords, fetchPostPages, loadPreviewRecords } = createPageLoader({
		windowObj: window,
		maxPage: 50,
		getMaxPage,
		concurrency: 3,
		requestGapMs: 200,
		fetchHtml,
		parseHtml,
		getPageNumbers,
		collectDetachedPageRecords,
		getDocState,
		getCurrentUserUid,
		buildPostUrl
	});
	function createContentFeatures({ windowObj, documentObj, navigatorObj, qs, qsa, createElement, clearElement, installPreviewImageFallback, installPreviewVotePanels }) {
		const ANSI_COLORS = [
			"black",
			"red",
			"green",
			"yellow",
			"blue",
			"magenta",
			"cyan",
			"white"
		];
		const NodeCtor = windowObj.Node;
		function createAnsiState() {
			return {
				fg: "",
				bg: "",
				bold: false,
				dim: false,
				italic: false,
				underline: false,
				strike: false,
				hidden: false,
				inverse: false
			};
		}
		function applyAnsiCodes(state, rawCodes) {
			const codes = rawCodes.length ? rawCodes : [0];
			for (let index = 0; index < codes.length; index += 1) {
				const code = Number(codes[index]);
				if (!Number.isFinite(code)) continue;
				if (code === 0) Object.assign(state, createAnsiState());
				else if (code === 1) state.bold = true;
				else if (code === 2) state.dim = true;
				else if (code === 3) state.italic = true;
				else if (code === 4) state.underline = true;
				else if (code === 7) state.inverse = true;
				else if (code === 8) state.hidden = true;
				else if (code === 9) state.strike = true;
				else if (code === 22) {
					state.bold = false;
					state.dim = false;
				} else if (code === 23) state.italic = false;
				else if (code === 24) state.underline = false;
				else if (code === 27) state.inverse = false;
				else if (code === 28) state.hidden = false;
				else if (code === 29) state.strike = false;
				else if (code === 39) state.fg = "";
				else if (code === 49) state.bg = "";
				else if (code >= 30 && code <= 37) state.fg = ANSI_COLORS[code - 30];
				else if (code >= 40 && code <= 47) state.bg = ANSI_COLORS[code - 40];
				else if (code >= 90 && code <= 97) state.fg = `bright-${ANSI_COLORS[code - 90]}`;
				else if (code >= 100 && code <= 107) state.bg = `bright-${ANSI_COLORS[code - 100]}`;
				else if (code === 38 || code === 48) {
					const mode = Number(codes[index + 1]);
					index += mode === 5 ? 2 : mode === 2 ? 4 : 0;
				}
			}
		}
		function getAnsiClasses(state) {
			return [
				state.fg && `xns-ansi-fg-${state.fg}`,
				state.bg && `xns-ansi-bg-${state.bg}`,
				state.bold && "xns-ansi-bold",
				state.dim && "xns-ansi-dim",
				state.italic && "xns-ansi-italic",
				state.underline && "xns-ansi-underline",
				state.strike && "xns-ansi-strike",
				state.hidden && "xns-ansi-hidden",
				state.inverse && "xns-ansi-inverse"
			].filter(Boolean);
		}
		function appendAnsiText(code, text, state) {
			if (!text) return;
			const classes = getAnsiClasses(state);
			if (!classes.length) {
				code.appendChild(documentObj.createTextNode(text));
				return;
			}
			const span = createElement("span", classes.join(" "));
			span.textContent = text;
			code.appendChild(span);
		}
		function isAnsiCodeBlock(pre) {
			const code = qs(pre, ":scope > code") || qs(pre, "code");
			const className = `${String(pre.className || "")} ${String(code?.className || "")}`;
			return Boolean(code && /(?:^|\s)(?:language-ansi|lang-ansi|ansi)(?:\s|$)/i.test(className));
		}
		function serializeAnsiNode(node) {
			if (node.nodeType === NodeCtor.TEXT_NODE) return node.nodeValue || "";
			if (node.nodeType !== NodeCtor.ELEMENT_NODE) return "";
			let output = "";
			const element = node;
			if (element.matches("span[data-ansicode]")) {
				const code = Number(element.getAttribute("data-ansicode"));
				if (Number.isInteger(code) && code >= 0 && code <= 127) output += String.fromCharCode(code);
			}
			Array.from(node.childNodes).forEach((child) => {
				output += serializeAnsiNode(child);
			});
			return output;
		}
		function renderAnsiCodeBlock(pre) {
			if (!isAnsiCodeBlock(pre)) return;
			const code = qs(pre, ":scope > code") || qs(pre, "code");
			if (!code || code.dataset.xnsAnsiRendered === "true") return;
			const source = serializeAnsiNode(code).replace(/\u0008/g, "").replace(/\u000d\u000a?/g, "\n").replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, "");
			clearElement(code);
			const state = createAnsiState();
			const ansiPattern = /\u001b\[([0-9;]*)m/g;
			let cursor = 0;
			let match;
			while (match = ansiPattern.exec(source)) {
				appendAnsiText(code, source.slice(cursor, match.index), state);
				applyAnsiCodes(state, match[1].split(";").filter((value) => value !== "").map(Number));
				cursor = ansiPattern.lastIndex;
			}
			appendAnsiText(code, source.slice(cursor), state);
			code.dataset.xnsAnsiRendered = "true";
		}
		function queryPreviewContent(root, selector, options = {}) {
			if (!root) return [];
			const isPreviewRoot = root.matches?.(".xns-preview-content") || root.closest?.(".xns-preview-content");
			let querySelector = selector;
			if (isPreviewRoot) querySelector = selector.split(",").map((part) => part.trim().replace(/^\.xns-preview-content\s+/, "")).join(", ");
			const matches = [];
			if (root.matches?.(selector)) matches.push(root);
			matches.push(...qsa(root, querySelector));
			const owner = root.matches?.(".content-item") ? root : null;
			return matches.filter((node) => {
				if (owner && node.closest?.(".content-item") !== owner) return false;
				if (options.skipRemote && (node.matches?.("[data-xns-remote]") || node.closest?.("[data-xns-remote]"))) return false;
				return true;
			});
		}
		function installPreviewMagicTabs(root, options = {}) {
			if (!root) return;
			if (!root.classList.contains("nsk-magic-tabs") && root.getElementsByClassName("nsk-magic-tabs").length === 0) return;
			queryPreviewContent(root, ".xns-preview-content .nsk-magic-tabs", options).forEach((tabs) => {
				const host = tabs;
				if (host.dataset.xnsMagicTabsBound === "true") return;
				const titles = qsa(tabs, ":scope > .nsk-magic-tab-title");
				const bodies = qsa(tabs, ":scope > .nsk-magic-tab-body");
				if (!titles.length || titles.length !== bodies.length) return;
				const activate = (selected) => {
					titles.forEach((title, index) => {
						const active = index === selected;
						title.classList.toggle("xns-active", active);
						title.setAttribute("aria-selected", active ? "true" : "false");
						bodies[index].classList.toggle("xns-active", active);
						bodies[index].setAttribute("aria-hidden", active ? "false" : "true");
					});
				};
				titles.forEach((title, index) => {
					title.setAttribute("role", "tab");
					title.setAttribute("tabindex", "0");
					title.addEventListener("click", () => activate(index));
					title.addEventListener("keydown", (event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							activate(index);
						}
					});
				});
				bodies.forEach((body) => body.setAttribute("role", "tabpanel"));
				activate(0);
				host.dataset.xnsMagicTabsBound = "true";
			});
		}
		function getDirectiveText(node) {
			if (!node || node.nodeType !== NodeCtor.ELEMENT_NODE || node.matches("pre, code")) return "";
			return (node.textContent || "").trim().replace(/\s+/g, " ");
		}
		function getMarkdownTabLabel(text) {
			return /^:::\s*tab-item(?:\s+(.+?))?\s*$/i.exec(text)?.[1]?.trim() || "标签页";
		}
		function installPreviewMarkdownTabs(root, options = {}) {
			if (!root || !(root.textContent || "").includes(":::: tabs")) return;
			queryPreviewContent(root, ".xns-preview-content .post-content, .xns-preview-content article.post-content", options).forEach((content) => {
				const host = content;
				if (host.dataset.xnsTabsBound === "true") return;
				const children = Array.from(content.children);
				const start = children.findIndex((node) => getDirectiveText(node) === ":::: tabs");
				if (start < 0) return;
				const tabs = [];
				const markers = [children[start]];
				let current = null;
				let end = -1;
				for (let index = start + 1; index < children.length; index += 1) {
					const node = children[index];
					const text = getDirectiveText(node);
					if (/^:::\s*tab-item(?:\s+(.+?))?\s*$/i.exec(text)) {
						current = {
							label: getMarkdownTabLabel(text),
							nodes: []
						};
						tabs.push(current);
						markers.push(node);
						continue;
					}
					if (text === ":::") {
						markers.push(node);
						current = null;
						continue;
					}
					if (text === "::::") {
						markers.push(node);
						end = index;
						break;
					}
					if (current) current.nodes.push(node);
				}
				if (end < 0 || !tabs.length) return;
				const wrapper = createElement("section", "xns-markdown-tabs");
				const nav = createElement("div", "xns-markdown-tabs-nav");
				nav.setAttribute("role", "tablist");
				wrapper.appendChild(nav);
				content.insertBefore(wrapper, children[start]);
				tabs.forEach((tab, tabIndex) => {
					const button = createElement("button", "xns-markdown-tab", tab.label);
					const panel = createElement("div", "xns-markdown-tab-panel");
					const active = tabIndex === 0;
					button.type = "button";
					button.setAttribute("role", "tab");
					button.setAttribute("aria-selected", active ? "true" : "false");
					panel.setAttribute("role", "tabpanel");
					if (active) {
						button.classList.add("is-active");
						panel.classList.add("is-active");
					}
					tab.nodes.forEach((node) => panel.appendChild(node));
					button.addEventListener("click", () => {
						Array.from(nav.children).forEach((item, index) => {
							const selected = index === tabIndex;
							item.classList.toggle("is-active", selected);
							item.setAttribute("aria-selected", selected ? "true" : "false");
						});
						Array.from(wrapper.querySelectorAll(".xns-markdown-tab-panel")).forEach((item, index) => {
							item.classList.toggle("is-active", index === tabIndex);
						});
					});
					nav.appendChild(button);
					wrapper.appendChild(panel);
				});
				markers.forEach((node) => node.remove());
				host.dataset.xnsTabsBound = "true";
			});
		}
		function fallbackCopyText(text) {
			const textarea = createElement("textarea");
			textarea.value = text;
			textarea.setAttribute("readonly", "");
			textarea.style.position = "fixed";
			textarea.style.top = "-10000px";
			textarea.style.left = "-10000px";
			textarea.style.opacity = "0";
			documentObj.body.appendChild(textarea);
			textarea.focus();
			textarea.select();
			let copied = false;
			try {
				copied = documentObj.execCommand("copy");
			} catch {
				copied = false;
			}
			textarea.remove();
			return copied;
		}
		function copyText(text) {
			if (navigatorObj.clipboard?.writeText) return navigatorObj.clipboard.writeText(text).catch(() => {
				if (!fallbackCopyText(text)) throw new Error("copy failed");
			});
			return fallbackCopyText(text) ? Promise.resolve() : Promise.reject(new Error("copy failed"));
		}
		function installPreviewCodeBlockElement(pre) {
			const host = pre;
			if (host.dataset.xnsCodeBound === "true") return;
			const code = qs(pre, ":scope > code") || qs(pre, "code");
			if (!code) return;
			host.dataset.xnsCodeBound = "true";
			host.classList.add("xns-code-block");
			const button = createElement("button", "xns-code-copy-btn", "复制");
			button.type = "button";
			button.setAttribute("aria-label", "复制代码");
			button.addEventListener("click", (event) => {
				event.preventDefault();
				event.stopPropagation();
				const text = code.innerText ?? code.textContent ?? "";
				button.disabled = true;
				copyText(text).then(() => {
					button.textContent = "已复制";
					button.classList.remove("xns-copy-failed");
				}).catch(() => {
					button.textContent = "复制失败";
					button.classList.add("xns-copy-failed");
				}).finally(() => {
					windowObj.setTimeout(() => {
						if (!button.isConnected) return;
						button.disabled = false;
						button.textContent = "复制";
						button.classList.remove("xns-copy-failed");
					}, 2e3);
				});
			});
			host.appendChild(button);
		}
		function installPreviewCodeBlocks(root, options = {}) {
			if (!root) return;
			if (root.localName !== "pre" && root.getElementsByTagName("pre").length === 0) return;
			queryPreviewContent(root, ".xns-preview-content pre", options).forEach(installPreviewCodeBlockElement);
		}
		function installPreviewFeatures(root, options = {}) {
			if (!root) return;
			installPreviewMagicTabs(root, options);
			installPreviewMarkdownTabs(root, options);
			if (root.localName === "pre" || root.getElementsByTagName("pre").length > 0) {
				const pres = queryPreviewContent(root, ".xns-preview-content pre", options);
				for (let i = 0; i < pres.length; i += 1) {
					renderAnsiCodeBlock(pres[i]);
					installPreviewCodeBlockElement(pres[i]);
				}
			}
			installPreviewImageFallback(root, options);
			installPreviewVotePanels(root, options);
		}
		return Object.freeze({
			installPreviewFeatures,
			installPreviewCodeBlocks
		});
	}
	var xnsContentFeatures = createContentFeatures({
		windowObj: window,
		documentObj: document,
		navigatorObj: navigator,
		qs,
		qsa,
		createElement,
		clearElement,
		installPreviewImageFallback,
		installPreviewVotePanels
	});
	var installPreviewFeatures = (root, options) => xnsContentFeatures.installPreviewFeatures(root, options);
	var THREAD_LAYOUT_PROPERTIES = [
		"--xns-indent",
		"--xns-thread-columns",
		"--xns-thread-stop-x",
		"--xns-thread-stop-width"
	];
	function createPreviewRenderUtils({ qs, qsa, createElement, buildPostUrl }) {
		function stripRenderArtifacts(item) {
			if (!item?.classList) return;
			qsa(item, ".xns-reply-list, .xns-remote-floor-link").forEach((node) => node.remove());
			qsa(item, ".xns-preview-menu").forEach((menu) => {
				menu.classList.remove("xns-preview-menu");
				qsa(menu, ".menu-item").forEach((menuItem) => {
					menuItem.classList.remove("xns-action-done");
					menuItem.removeAttribute("data-xns-action");
					if (menuItem.classList.contains("xns-preview-menu-item")) menuItem.remove();
					else menuItem.removeAttribute("data-xns-menu-hidden");
				});
			});
			item.classList.remove("xns-comment-root", "xns-comment-child", "xns-comment-leaf", "xns-floor-highlight");
			item.removeAttribute("data-xns-floor");
			item.removeAttribute("data-xns-depth");
			item.removeAttribute("data-xns-parent-floor");
			item.removeAttribute("data-xns-remote");
			item.removeAttribute("data-xns-source-page");
			THREAD_LAYOUT_PROPERTIES.forEach((property) => item.style.removeProperty(property));
		}
		const cachedOrigin = typeof window !== "undefined" && window.location?.origin ? window.location.origin : "";
		const DIGITS_RE = /^\d{1,15}$/;
		function buildFloorHref(postId, page, floor) {
			if (cachedOrigin && DIGITS_RE.test(postId) && Number.isSafeInteger(page) && page > 0 && Number.isSafeInteger(floor) && floor >= 0) return `${cachedOrigin}/post-${postId}-${page}#${floor}`;
			return buildPostUrl(postId, page, floor)?.href || null;
		}
		function setFloorLinkUrl(source, record, postId, href) {
			if (!source) return;
			const resolvedHref = href ?? buildFloorHref(postId, record.page, record.floor);
			if (!resolvedHref) return;
			source.href = resolvedHref;
			source.target = "_blank";
			source.rel = "noopener noreferrer";
			const label = `打开原楼层 #${record.floor}`;
			source.title = label;
			source.setAttribute("aria-label", label);
		}
		function addRemoteNote(record, postId, remote = record.node?.hasAttribute("data-xns-remote") === true) {
			const node = record.node;
			if (!node) return;
			const rawLinks = node.getElementsByClassName("floor-link");
			const floorLinks = [];
			let existing = null;
			let wrapper = null;
			for (let i = 0; i < rawLinks.length; i += 1) {
				const link = rawLinks[i];
				const parent = link.parentElement;
				const inWrapper = Boolean(parent?.classList.contains("floor-link-wrapper"));
				if (inWrapper || link.closest(".nsk-content-meta-info")) {
					floorLinks.push(link);
					if (!existing || inWrapper && !wrapper) {
						existing = link;
						wrapper = inWrapper ? parent : null;
					}
				}
			}
			const href = buildFloorHref(postId, record.page, record.floor);
			if (!remote) {
				for (let i = 0; i < floorLinks.length; i += 1) setFloorLinkUrl(floorLinks[i], record, postId, href);
				return;
			}
			let source = existing;
			if (!source) {
				let meta = null;
				for (let child = node.firstElementChild; child; child = child.nextElementSibling) if (child.classList.contains("nsk-content-meta-info")) {
					meta = child;
					break;
				}
				wrapper = createElement("div", "floor-link-wrapper");
				source = createElement("a", "floor-link", `#${record.floor}`);
				wrapper.appendChild(source);
				(meta || node).appendChild(wrapper);
				setFloorLinkUrl(source, record, postId, href);
			} else {
				source.textContent = `#${record.floor}`;
				if (!wrapper) {
					wrapper = source.closest(".floor-link-wrapper");
					if (!wrapper) {
						const created = createElement("div", "floor-link-wrapper");
						source.replaceWith(created);
						created.appendChild(source);
						wrapper = created;
					}
				}
				for (let i = 0; i < floorLinks.length; i += 1) setFloorLinkUrl(floorLinks[i], record, postId, href);
			}
			wrapper?.classList.add("xns-remote-floor-link");
		}
		return Object.freeze({
			stripRenderArtifacts,
			addRemoteNote
		});
	}
	var xnsPreviewRenderUtils = createPreviewRenderUtils({
		qs,
		qsa,
		createElement,
		buildPostUrl
	});
	var stripRenderArtifacts = (item) => xnsPreviewRenderUtils.stripRenderArtifacts(item);
	var addRemoteNote = (record, postId, remote) => xnsPreviewRenderUtils.addRemoteNote(record, postId, remote);
	function createPageStatusFormatter({ maxPage, getMaxPage }) {
		function format(options = {}) {
			const configuredLimit = Number(options.pageLimit) || Number(getMaxPage?.()) || maxPage;
			const pageLimit = Math.min(maxPage, Math.max(1, configuredLimit));
			const totalPages = Number(options.totalPages) || 0;
			const loadedPages = Math.max(0, Number(options.loadedPages) || 0);
			const failedCount = Array.isArray(options.failedPages) ? options.failedPages.length : 0;
			const targetPages = Math.min(pageLimit, totalPages || loadedPages);
			const pageProgress = targetPages ? `已读取 ${loadedPages}/${targetPages} 页` : "";
			const stage = options.loading ? pageProgress ? `正在读取其他分页 · ${pageProgress}` : "正在读取其他分页…" : pageProgress;
			const failed = failedCount ? `${failedCount} 页读取失败` : "";
			const challengeCount = Array.isArray(options.challengePages) ? options.challengePages.length : 0;
			const challenge = challengeCount ? `${challengeCount} 页被 Cloudflare 验证拦截，请完成验证后重试` : "";
			const truncated = options.truncated ? `帖子共 ${totalPages || pageLimit} 页，仅读取前 ${pageLimit} 页，后面的内容没有显示` : "";
			const detail = [
				stage,
				failed,
				challenge,
				truncated
			].filter(Boolean).join(" · ");
			return {
				targetPages,
				loadedPages,
				failedCount,
				stage,
				failed,
				challenge,
				challengeCount,
				truncated,
				detail,
				compact: [
					Number.isFinite(options.commentCount) ? `${options.commentCount} 条回复` : "",
					failedCount ? `${failedCount} 页失败` : "",
					challengeCount ? `${challengeCount} 页需验证` : ""
				].filter(Boolean).join(" · ") || detail,
				tone: failedCount ? "is-failed" : ""
			};
		}
		return Object.freeze({ format });
	}
	var formatPageStatus = createPageStatusFormatter({
		maxPage: 50,
		getMaxPage
	}).format;
	var THREAD_STEP = 18;
	var THREAD_LINE_WIDTH = 3;
	var INDENT_VALUES = Array.from({ length: 9 }, (_, level) => `${level * THREAD_STEP}px`);
	var STOP_X_VALUES = Array.from({ length: 8 }, (_, level) => `${level * THREAD_STEP + 6}px`);
	var THREAD_COLUMN_CACHE = new Array(256);
	THREAD_COLUMN_CACHE[0] = "none";
	function threadColumnImage(levels) {
		let mask = 0;
		for (let i = 0; i < levels.length; i += 1) {
			const level = levels[i];
			if (level >= 0 && level <= 7) mask |= 1 << level;
		}
		let cached = THREAD_COLUMN_CACHE[mask];
		if (cached !== void 0) return cached;
		const stops = [];
		for (let level = 0; level <= 7; level += 1) {
			if ((mask & 1 << level) === 0) continue;
			const x = level * THREAD_STEP + 6;
			stops.push(`transparent ${x}px`, `var(--xns-thread-line) ${x}px`, `var(--xns-thread-line) ${x + THREAD_LINE_WIDTH}px`, `transparent ${x + THREAD_LINE_WIDTH}px`);
		}
		cached = `linear-gradient(to right, ${stops.join(", ")})`;
		THREAD_COLUMN_CACHE[mask] = cached;
		return cached;
	}
	function createPreviewRenderer({ document, windowObj, state, pageInfo, selectors, qs, qsa, createElement, clearElement, getPostInfo, buildPostUrl, getDocState, getCommentId, getSsrCommentCounts, safeCount, sanitizeImportedNode, materializeCommentNode, getDirectCommentMenu, ensurePreviewMenu, stripRenderArtifacts, flattenReplyTree, createCommentVirtualizer, addRemoteNote, formatPageStatus, openPreviewEditor }) {
		function ensurePreviewEditOption(node, record) {
			if (!node || !record?.isMine) return;
			const menu = getDirectCommentMenu(node);
			if (!menu) return;
			let item = qsa(menu, ":scope > .menu-item").find((el) => (el.textContent || "").trim() === "编辑" && !el.dataset?.xnsAction);
			if (record.current && item) {
				item.setAttribute("aria-label", "编辑");
				return;
			}
			if (!item) {
				item = createElement("span", "menu-item xns-preview-menu-item");
				item.setAttribute("role", "button");
				item.tabIndex = 0;
				item.innerHTML = "<svg class=\"iconpark-icon\" aria-hidden=\"true\"><use href=\"#edit\"></use></svg><span>编辑</span>";
				menu.appendChild(item);
			}
			item.setAttribute("aria-label", "编辑");
			if (record.current) return;
			if (item.dataset.xnsEditBound === "true") return;
			item.dataset.xnsEditBound = "true";
			item.addEventListener("click", (event) => {
				event.preventDefault();
				event.stopPropagation();
				if (node.closest(".xns-overlay")) {
					openPreviewEditor(node, record);
					return;
				}
				if (state.post?.requestNativeEdit?.(record)) return;
				const postId = record.postId || pageInfo?.postId || getPostInfo(windowObj.location.href)?.postId || "";
				const floor = record.floor;
				const url = buildPostUrl(postId, record.page || 1, floor >= 0 ? floor : null);
				if (url) windowObj.open(url.href, "_blank", "noopener");
			});
		}
		function applyThreadGeometry(node, record, depth, thread) {
			const level = threadLevel(Math.max(0, depth));
			const wasChild = node.classList.contains("xns-comment-child");
			node.setAttribute("data-xns-depth", String(level));
			node.classList.toggle("xns-comment-root", level === 0);
			node.classList.toggle("xns-comment-child", level > 0);
			node.classList.toggle("xns-comment-leaf", level > 0 && !record.children?.length);
			if (level === 0) {
				if (wasChild) {
					node.style.setProperty("--xns-indent", "0px");
					node.style.setProperty("--xns-thread-columns", "none");
					node.style.setProperty("--xns-thread-stop-x", "6px");
					node.style.setProperty("--xns-thread-stop-width", "0px");
				}
				return;
			}
			node.style.setProperty("--xns-indent", INDENT_VALUES[level] ?? `${level * THREAD_STEP}px`);
			let columns;
			if (thread) columns = threadColumnImage(thread.full);
			else columns = THREAD_COLUMN_CACHE[(1 << Math.min(level, 8)) - 1] ?? threadColumnImage(Array.from({ length: level }, (_, index) => index));
			node.style.setProperty("--xns-thread-columns", columns);
			const stop = thread ? thread.stop : -1;
			node.style.setProperty("--xns-thread-stop-x", stop >= 0 ? STOP_X_VALUES[stop] ?? `${stop * THREAD_STEP + 6}px` : "6px");
			node.style.setProperty("--xns-thread-stop-width", stop >= 0 ? `${THREAD_LINE_WIDTH}px` : "0px");
		}
		function updateThreadGeometry(node, entry) {
			if (!entry.record) return;
			applyThreadGeometry(node, entry.record, entry.depth ?? 0, entry.thread);
		}
		function prepareCommentRecord(record, depth, thread) {
			const wasFresh = !record.node && !record.current;
			const node = materializeCommentNode(record);
			if (!node) return null;
			if (!wasFresh) stripRenderArtifacts(record.node);
			node.setAttribute("data-xns-floor", String(record.floor));
			if (!record.current) {
				node.setAttribute("data-xns-remote", "true");
				node.setAttribute("data-xns-source-page", String(record.page));
			}
			applyThreadGeometry(node, record, depth, thread);
			if (depth > 0 && record.parent) node.setAttribute("data-xns-parent-floor", String(record.parent.floor));
			ensurePreviewMenu(node, {
				includeFavorite: false,
				counts: record.counts || void 0
			});
			ensurePreviewEditOption(node, record);
			return node;
		}
		function appendNestedRecord(record, container, depth, thread) {
			const node = prepareCommentRecord(record, depth, thread);
			if (!node) return;
			container.appendChild(node);
			if (!record.children.length) return;
			const replyList = createElement("ul", "xns-reply-list");
			const full = thread ? thread.full : Array.from({ length: depth }, (_, index) => index);
			record.children.forEach((child, index) => {
				const isLastChild = index === record.children.length - 1;
				appendNestedRecord(child, replyList, depth + 1, {
					full: isLastChild ? full : full.concat(depth),
					stop: isLastChild ? depth : -1
				});
			});
			node.appendChild(replyList);
		}
		function buildPreviewPostNode(parsed, info) {
			const postRoot = qs(parsed, ".nsk-post");
			let node = sanitizeImportedNode(postRoot?.matches?.(".content-item") ? postRoot : qs(postRoot, ":scope > .content-item, .content-item") || postRoot || qs(parsed, selectors.postContent), { keepCommentMenu: true });
			if (!node) return null;
			if (node.matches?.("article.post-content")) {
				const wrapper = createElement("div", "content-item");
				wrapper.appendChild(node);
				node = wrapper;
			}
			node.classList.add("content-item", "xns-preview-post", "xns-comment-root");
			node.setAttribute("data-xns-floor", "0");
			node.setAttribute("data-xns-target-type", "post");
			node.setAttribute("data-xns-post-id", info.postId);
			const floorLink = qs(node, ".floor-link-wrapper > .floor-link, .nsk-content-meta-info .floor-link");
			const floorUrl = buildPostUrl(info.postId, 1, 0);
			if (floorLink && floorUrl) {
				floorLink.href = floorUrl.href;
				floorLink.target = "_blank";
				floorLink.rel = "noopener noreferrer";
				floorLink.title = "打开原帖 #0";
				floorLink.setAttribute("aria-label", "打开原帖 #0");
			}
			const postState = getDocState(parsed);
			const postCommentId = getCommentId(node);
			const counts = postCommentId !== null && postState ? getSsrCommentCounts(postState, postCommentId) : null;
			if (counts) {
				const collectionCount = safeCount(postState?.postData?.collectionCount);
				if (collectionCount !== null) counts.favorite = collectionCount;
				if (postState?.postData?.collected) counts.collected = true;
			}
			ensurePreviewMenu(node, {
				includeFavorite: true,
				counts
			});
			return node;
		}
		function renderPreviewStatus(section, options = {}) {
			const status = formatPageStatus(options);
			const statusNode = options.statusNode || qs(section, ":scope > .xns-preview-status") || createElement("div", "xns-preview-status");
			if (!statusNode.parentNode) section.insertBefore(statusNode, qs(section, ":scope > .xns-preview-thread"));
			clearElement(statusNode);
			statusNode.className = options.statusNode ? "xns-modal-toolbar-status xns-preview-status" : "xns-preview-status";
			statusNode.removeAttribute("title");
			statusNode.setAttribute("role", "status");
			statusNode.setAttribute("aria-live", "polite");
			if (options.loading) {
				statusNode.classList.add("is-loading");
				statusNode.appendChild(createElement("span", "xns-page-loading", status.stage));
			} else if (status.stage) statusNode.appendChild(createElement("span", "xns-page-complete", status.stage));
			if (status.failed) {
				statusNode.classList.add("is-failed");
				statusNode.appendChild(createElement("span", "xns-page-failed", status.failed));
				if (typeof options.onRetry === "function") {
					const retry = createElement("button", "xns-inline-retry", "重试");
					retry.type = "button";
					retry.title = "重新读取失败分页";
					retry.setAttribute("aria-label", "重新读取失败分页");
					retry.addEventListener("click", (event) => {
						event.preventDefault();
						event.stopPropagation();
						options.onRetry?.();
					});
					statusNode.appendChild(retry);
				}
			}
			if (status.challenge) {
				statusNode.classList.add("is-failed");
				statusNode.appendChild(createElement("span", "xns-page-challenge", status.challenge));
			}
			if (status.truncated) {
				statusNode.classList.add("is-truncated");
				statusNode.appendChild(createElement("span", "xns-page-truncated", status.truncated));
			}
			statusNode.hidden = !statusNode.childNodes.length;
			return statusNode;
		}
		function renderPreviewRecords(section, info, records, options = {}) {
			const heading = qs(section, ":scope > h3");
			const thread = qs(section, ":scope > .xns-preview-thread");
			if (!heading || !thread) return;
			const threadHost = thread;
			heading.textContent = `${records.length} 条回复`;
			qs(section, ":scope > .xns-preview-empty")?.remove();
			if (records.length) {
				const onNodeMounted = (node, entry) => {
					const record = entry.record;
					if (!record) return;
					addRemoteNote(record, info.postId, record.page !== info.page);
					options.onNodeMounted?.(node, record);
				};
				const onNodeUnmounted = (node, entry) => {
					const record = entry.record;
					if (!record) return;
					if (!record.current) record.node = null;
					options.onNodeUnmounted?.(node, record);
				};
				const renderItem = (entry) => entry.record ? prepareCommentRecord(entry.record, entry.depth ?? 0, entry.thread) : null;
				const virtualizerOptions = {
					getViewport: () => thread.closest(".xns-modal-body") || windowObj,
					renderItem,
					onMount: onNodeMounted,
					onUnmount: onNodeUnmounted,
					onUpdate: updateThreadGeometry
				};
				const flatEntries = flattenReplyTree(records);
				(threadHost.__xnsVirtualizer || createCommentVirtualizer({
					windowObj,
					documentObj: document,
					createElement,
					estimatedHeight: 135,
					overscanScreens: 2
				}).mount(threadHost, virtualizerOptions)).setEntries(flatEntries, virtualizerOptions);
			} else {
				threadHost.__xnsVirtualizer?.destroy();
				clearElement(thread);
				section.appendChild(createElement("p", "xns-status xns-preview-empty", "没有读取到评论。"));
			}
			renderPreviewStatus(section, options);
		}
		return Object.freeze({
			ensurePreviewEditOption,
			prepareCommentRecord,
			updateThreadGeometry,
			appendNestedRecord,
			buildPreviewPostNode,
			renderPreviewStatus,
			renderPreviewRecords
		});
	}
	var xnsPreviewRenderer = createPreviewRenderer({
		document,
		windowObj: window,
		state,
		pageInfo,
		selectors: SELECTORS,
		qs,
		qsa,
		createElement,
		clearElement,
		getPostInfo,
		buildPostUrl,
		getDocState,
		getCommentId,
		getSsrCommentCounts,
		safeCount,
		sanitizeImportedNode,
		materializeCommentNode,
		getDirectCommentMenu,
		ensurePreviewMenu,
		stripRenderArtifacts,
		flattenReplyTree,
		createCommentVirtualizer,
		addRemoteNote,
		formatPageStatus,
		openPreviewEditor
	});
	var buildPreviewPostNode = (parsed, info) => xnsPreviewRenderer.buildPreviewPostNode(parsed, info);
	var prepareCommentRecord = (record, depth, thread) => xnsPreviewRenderer.prepareCommentRecord(record, depth, thread);
	var updateThreadGeometry = (node, entry) => xnsPreviewRenderer.updateThreadGeometry(node, entry);
	var renderPreviewRecords = (section, info, records, options) => xnsPreviewRenderer.renderPreviewRecords(section, info, records, options);
	function createPostPageController({ documentObj, windowObj, appState, selectors, maxPage, findCommentList, createElement, qs, qsa, fetchHtml, parseHtml, getFloor, getCommentItems, sanitizeImportedNode, releaseCommentNode, getSsrState, getCurrentUserUid, getCommentRecord, collectDetachedPageRecords, fetchPostPages, flattenReplyTree, createCommentVirtualizer, prepareCommentRecord, updateThreadGeometry, addRemoteNote, installPreviewFeatures, formatPageStatus, updateSettings, getMaxPage, buildPostUrl }) {
		const NATIVE_EDIT_REQUEST_KEY = "xns-comment-preview-native-edit";
		return class PostPageController {
			info;
			list;
			originalChildren;
			records;
			loadedPages;
			failedPages;
			challengePages;
			truncated;
			totalPages;
			toolbar;
			statusNode;
			loadingNode;
			toolbarStatusText;
			toolbarStatusTone;
			toolbarStatusDetail;
			loading;
			hasRemotePages;
			virtualizer;
			generation;
			progressiveTimer;
			progressiveRendered;
			composer;
			requestController;
			constructor(info) {
				this.info = info;
				this.list = null;
				this.originalChildren = [];
				this.records = [];
				this.loadedPages = 0;
				this.failedPages = [];
				this.challengePages = [];
				this.truncated = false;
				this.totalPages = null;
				this.toolbar = null;
				this.statusNode = null;
				this.loadingNode = null;
				this.toolbarStatusText = "";
				this.toolbarStatusTone = "";
				this.toolbarStatusDetail = "";
				this.loading = false;
				this.hasRemotePages = false;
				this.virtualizer = null;
				this.generation = 0;
				this.progressiveTimer = 0;
				this.progressiveRendered = false;
				this.composer = null;
				this.requestController = null;
			}
			consumeNativeEditRequest() {
				try {
					const raw = windowObj.sessionStorage?.getItem(NATIVE_EDIT_REQUEST_KEY);
					windowObj.sessionStorage?.removeItem(NATIVE_EDIT_REQUEST_KEY);
					const request = raw ? JSON.parse(raw) : null;
					if (!request || String(request.postId) !== String(this.info.postId)) return null;
					if (!/^\d{1,15}$/.test(String(request.floor))) return null;
					return String(request.floor);
				} catch {
					return null;
				}
			}
			openNativeEditAfterReload(floor) {
				if (this.applyNativeEdit(this.getSsrCommentIndex(null, floor))) return;
				const started = Date.now();
				const findEdit = () => {
					const comment = Array.from(this.list?.children || []).find((node) => node.nodeType === 1 && String(node.id) === String(floor));
					return Array.from(comment?.querySelectorAll?.(":scope > .comment-menu > .menu-item, :scope > .comment-actions > .menu-item") || []).find((item) => (item.textContent || "").trim() === "编辑");
				};
				const check = () => {
					const edit = findEdit();
					if (edit) {
						edit.click();
						return;
					}
					if (Date.now() - started < 12e3) windowObj.setTimeout(check, 80);
				};
				check();
			}
			rememberNativeEditRequest(floor) {
				try {
					windowObj.sessionStorage?.setItem(NATIVE_EDIT_REQUEST_KEY, JSON.stringify({
						postId: this.info.postId,
						floor: String(floor)
					}));
					return true;
				} catch {
					return false;
				}
			}
			getSsrCommentIndex(commentId, floor) {
				const comments = getSsrState(documentObj)?.postData?.comments;
				if (!Array.isArray(comments)) return -1;
				if (commentId !== null && commentId !== void 0) {
					const byCommentId = comments.findIndex((item) => String(item?.commentId) === String(commentId));
					if (byCommentId >= 0) return byCommentId;
				}
				if (floor === null || floor === void 0) return -1;
				return comments.findIndex((item) => String(item?.floorIndex) === String(floor));
			}
			applyNativeEdit(index) {
				if (!Number.isInteger(index) || index < 0) return false;
				const editor = windowObj.editor;
				if (typeof editor?.edit !== "function") return false;
				editor.edit(index);
				return true;
			}
			async init() {
				this.list = await this.waitForCommentList();
				if (!this.list) return;
				this.originalChildren = Array.from(this.list.childNodes);
				this.createToolbar();
				const nativeEditFloor = this.consumeNativeEditRequest();
				if (nativeEditFloor) {
					await this.reloadPages();
					this.openNativeEditAfterReload(nativeEditFloor);
					return;
				}
				await this.reloadPages();
			}
			waitForCommentList() {
				const immediate = findCommentList();
				if (immediate) return Promise.resolve(immediate);
				return new Promise((resolve) => {
					let settled = false;
					let observer = null;
					let fallbackTimer = 0;
					const finish = (list) => {
						if (settled) return;
						settled = true;
						observer?.disconnect();
						if (fallbackTimer) windowObj.clearTimeout(fallbackTimer);
						resolve(list);
					};
					const check = () => {
						const list = findCommentList();
						if (list) finish(list);
					};
					const root = documentObj.body || documentObj.documentElement;
					if (root && typeof windowObj.MutationObserver === "function") {
						observer = new windowObj.MutationObserver(check);
						observer.observe(root, {
							childList: true,
							subtree: true
						});
						fallbackTimer = windowObj.setTimeout(() => finish(findCommentList()), 12e3);
						check();
						return;
					}
					const started = Date.now();
					const poll = () => {
						const list = findCommentList();
						if (list || Date.now() - started > 12e3) finish(list);
						else fallbackTimer = windowObj.setTimeout(poll, 80);
					};
					poll();
				});
			}
			createToolbar() {
				if (this.toolbar || !this.list) return;
				const list = this.list;
				const toolbar = createElement("nav", "xns-post-toolbar");
				toolbar.setAttribute("aria-label", "评论布局");
				const modeSwitch = createElement("span", "xns-post-mode-switch");
				modeSwitch.setAttribute("role", "group");
				modeSwitch.setAttribute("aria-label", "评论布局");
				[[
					"thread",
					"楼中楼",
					"切换到楼中楼布局"
				], [
					"original",
					"原版",
					"恢复官方评论布局"
				]].forEach(([mode, text, title]) => {
					const button = createElement("button", "", text);
					button.type = "button";
					button.dataset.mode = mode;
					button.title = title;
					button.setAttribute("aria-label", title);
					button.addEventListener("click", () => this.setMode(mode));
					modeSwitch.appendChild(button);
				});
				toolbar.appendChild(modeSwitch);
				toolbar.appendChild(createElement("span", "xns-toolbar-status"));
				const refresh = createElement("button", "xns-post-refresh", "刷新");
				refresh.type = "button";
				refresh.title = "重新读取当前页和评论分页";
				refresh.setAttribute("aria-label", "重新读取当前页和评论分页");
				refresh.addEventListener("click", () => {
					if (this.loading) return;
					if (this.failedPages.length) this.reloadPages({
						onlyPages: [...this.failedPages],
						initialChallengePages: [...this.challengePages]
					});
					else this.reloadPages({ refreshCurrentPage: true });
				});
				toolbar.appendChild(refresh);
				list.closest(selectors.commentContainer)?.insertBefore(toolbar, list);
				this.toolbar = toolbar;
				this.updateToolbar();
			}
			updateToolbar() {
				const toolbar = this.toolbar;
				if (!toolbar) return;
				qsa(toolbar, "[data-mode]").forEach((button) => {
					button.setAttribute("aria-pressed", String(button.dataset.mode === appState.mode));
				});
				const refresh = qs(toolbar, ".xns-post-refresh");
				if (refresh) {
					refresh.disabled = this.loading;
					refresh.setAttribute("aria-busy", String(this.loading));
					const retrying = !this.loading && this.failedPages.length > 0;
					refresh.textContent = retrying ? "重试" : "刷新";
					refresh.title = retrying ? "重新读取分页" : "重新读取当前页和评论分页";
					refresh.setAttribute("aria-label", retrying ? "重新读取分页" : "重新读取当前页和评论分页");
				}
				const status = qs(toolbar, ".xns-toolbar-status");
				if (!status) return;
				const text = this.toolbarStatusText || (this.records.length ? `${this.records.length} 条评论` : "读取中…");
				status.className = `xns-toolbar-status${this.toolbarStatusTone ? ` ${this.toolbarStatusTone}` : ""}`;
				status.textContent = text;
				const detail = this.toolbarStatusDetail || (text.length > 24 ? text : "");
				if (detail && detail !== text) status.title = detail;
				else if (text.length > 24) status.title = text;
				else status.removeAttribute("title");
			}
			async reloadPages(options = {}) {
				if (!this.list) return;
				const pageLimit = Math.min(maxPage, Math.max(1, Number(getMaxPage?.()) || maxPage));
				const retryPages = Array.isArray(options.onlyPages) ? [...new Set(options.onlyPages.map((page) => Number(page)).filter((page) => Number.isInteger(page) && page >= 1 && page <= pageLimit))] : [];
				const retryOnly = retryPages.length > 0;
				const generation = ++this.generation;
				this.clearProgressiveRender();
				this.progressiveRendered = false;
				this.requestController?.abort();
				const requestController = windowObj.AbortController ? new windowObj.AbortController() : null;
				this.requestController = requestController;
				this.loading = true;
				this.showLoading(retryOnly ? `正在重试 ${retryPages.length} 个失败分页…` : "正在读取评论分页…");
				try {
					if (options.refreshCurrentPage) await this.adoptNewReplies(generation, requestController?.signal);
					if (generation !== this.generation) return;
					if (!retryOnly) this.loadCurrentPage();
					if (appState.mode === "thread") this.render({ progressive: true });
					await this.loadPages(generation, {
						...options,
						onlyPages: retryOnly ? retryPages : void 0
					}, requestController?.signal);
					if (generation !== this.generation) return;
					this.clearProgressiveRender();
					this.loading = false;
					if (appState.mode === "thread") this.render();
					else this.showStatus("原版评论已刷新。");
				} catch (error) {
					if (isAbortError(error)) return;
					if (generation !== this.generation) return;
					this.restoreOriginal();
					this.showStatus(`楼中楼读取失败：${error.message || "网络错误"}，已保留原版布局。`);
				} finally {
					if (this.requestController === requestController) this.requestController = null;
					if (generation === this.generation) {
						this.clearProgressiveRender();
						this.loading = false;
						this.loadingNode?.remove();
						this.loadingNode = null;
						this.updateToolbar();
					}
				}
			}
			loadCurrentPage() {
				const state = getSsrState(documentObj);
				const records = [];
				this.originalChildren.forEach((item, index) => {
					if (item.nodeType !== 1) return;
					const record = getCommentRecord(item, this.info.postId, this.info.page, index, true, {
						keepCommentMenu: true,
						state,
						getCurrentUserUid
					});
					if (record) records.push(record);
				});
				this.records = records;
				this.loadedPages = 1;
				this.failedPages = [];
				this.challengePages = [];
				const discovered = getPageNumbers(documentObj, this.info.postId);
				this.totalPages = discovered.size ? Math.max(...discovered, this.info.page) : this.info.page;
				this.truncated = this.totalPages > getMaxPage();
				this.hasRemotePages = this.totalPages > 1 || this.info.page > 1;
			}
			async adoptNewReplies(generation, signal) {
				const list = this.list;
				if (!list) return;
				try {
					const response = await fetchHtml(buildPostUrl(this.info.postId, this.info.page), {
						noStore: true,
						signal
					});
					if (generation !== this.generation) return;
					const parsed = parseHtml(response.html);
					const knownFloors = new Set(this.originalChildren.filter((node) => node.nodeType === Node.ELEMENT_NODE).map((node) => getFloor(node)).filter((floor) => floor !== null));
					getCommentItems(parsed).forEach((item) => {
						const floor = getFloor(item);
						if (floor === null || knownFloors.has(floor)) return;
						const imported = sanitizeImportedNode(item, { keepCommentMenu: true });
						if (!imported) return;
						knownFloors.add(floor);
						list.appendChild(imported);
						this.originalChildren.push(imported);
					});
				} catch {}
			}
			async loadPages(generation, options = {}, signal) {
				const retryPages = Array.isArray(options.onlyPages) ? options.onlyPages : [];
				const retryOnly = retryPages.length > 0;
				this.failedPages = retryOnly ? [...retryPages] : [];
				this.challengePages = retryOnly ? (options.initialChallengePages || []).filter((page) => retryPages.includes(Number(page))).map(Number) : [];
				const merger = createRecordMerger(this.records);
				const updateProgress = (progress) => {
					if (!progress || generation !== this.generation) return;
					this.loadedPages = progress.loadedPages;
					this.failedPages = [...progress.failedPages];
					this.challengePages = [...progress.challengePages || []];
					this.truncated = progress.truncated;
					this.totalPages = progress.totalPages;
					this.records = merger.records;
					this.scheduleProgressiveRender(generation);
				};
				const fresh = options.noStore === true || options.refreshCurrentPage === true;
				const pageLimit = Math.min(maxPage, Math.max(1, Number(getMaxPage?.()) || maxPage));
				const knownTotalPages = Math.max(1, Number(this.totalPages) || pageLimit);
				const initialLoadedPages = retryOnly ? Array.from({ length: Math.min(pageLimit, knownTotalPages) }, (_, index) => index + 1).filter((page) => !retryPages.includes(page)) : void 0;
				const { loadedPages, failedPages, challengePages, truncated, totalPages } = await fetchPostPages(this.info, documentObj, {
					noStore: fresh,
					allowCache: !fresh,
					retainDocuments: false,
					...retryOnly ? {
						onlyPages: retryPages,
						initialLoadedPages,
						initialFailedPages: retryPages,
						initialChallengePages: (options.initialChallengePages || []).filter((page) => retryPages.includes(Number(page)))
					} : {},
					signal,
					onPageLoaded: (page, root, progress) => {
						if (generation !== this.generation) return;
						if (page !== this.info.page) {
							merger.add(this.collectRemoteRecords(root, page));
							updateProgress(progress);
						}
					},
					onPageFailed: (_page, progress) => updateProgress(progress),
					isAborted: () => generation !== this.generation
				});
				if (generation !== this.generation) return;
				this.loadedPages = loadedPages;
				this.failedPages = failedPages;
				this.challengePages = challengePages;
				this.truncated = truncated;
				this.totalPages = totalPages;
				this.records = merger.records;
			}
			scheduleProgressiveRender(generation) {
				if (generation !== this.generation || appState.mode !== "thread" || this.progressiveTimer) return;
				const delay = this.progressiveRendered ? 500 : 300;
				this.progressiveTimer = windowObj.setTimeout(() => {
					this.progressiveTimer = 0;
					if (generation !== this.generation || !this.loading || appState.mode !== "thread") return;
					this.progressiveRendered = true;
					this.render({ progressive: true });
				}, delay);
			}
			clearProgressiveRender() {
				if (this.progressiveTimer) windowObj.clearTimeout(this.progressiveTimer);
				this.progressiveTimer = 0;
			}
			collectRemoteRecords(root, page) {
				const state = getSsrState(root);
				return collectDetachedPageRecords(root, this.info.postId, page, {
					keepCommentMenu: true,
					state,
					getCurrentUserUid
				});
			}
			setMode(mode) {
				if (!["thread", "original"].includes(mode)) return;
				appState.mode = mode;
				this.updateToolbar();
				if (mode === "original") this.restoreOriginal();
				else if (this.records.length) {
					if (this.records.some((record) => !record.current && !record.node && !record.html)) this.reloadPages();
					else this.render();
				} else this.reloadPages();
				updateSettings({ mode });
			}
			prepareNativeEdit(comment) {
				if (!this.virtualizer || !this.originalChildren.includes(comment)) return false;
				const floor = Number(comment.getAttribute("data-xns-floor") ?? comment.id);
				const index = this.getSsrCommentIndex(getCommentId(comment), Number.isInteger(floor) ? floor : null);
				if (this.applyNativeEdit(index)) return true;
				if (!Number.isInteger(floor) || floor < 0 || !this.rememberNativeEditRequest(floor)) return false;
				windowObj.location.reload();
				return true;
			}
			requestNativeEdit(record) {
				const floor = Number(record?.floor);
				const page = Number(record?.page) || 1;
				if (!Number.isInteger(floor) || floor < 0 || !this.rememberNativeEditRequest(floor)) return false;
				const url = buildPostUrl(this.info.postId, page, floor);
				if (!url) return false;
				windowObj.location.assign(url.href);
				return true;
			}
			showLoading(text) {
				this.loadingNode?.remove();
				this.loadingNode = null;
				this.toolbarStatusText = this.records.length ? `${this.records.length} 条评论` : text;
				this.toolbarStatusTone = "is-loading";
				this.toolbarStatusDetail = text;
				this.updateToolbar();
			}
			showStatus(text, tone = "", visibleText = "") {
				this.statusNode?.remove();
				this.statusNode = null;
				this.toolbarStatusText = visibleText || (this.records.length ? `${this.records.length} 条评论` : text);
				this.toolbarStatusTone = tone;
				this.toolbarStatusDetail = text;
				this.updateToolbar();
			}
			render(options = {}) {
				if (!this.list || appState.mode !== "thread") return;
				const virtualizerOptions = {
					getViewport: () => windowObj,
					renderItem: (entry) => entry.record ? prepareCommentRecord(entry.record, entry.depth ?? 0, entry.thread) : null,
					onMount: (node, entry) => {
						const record = entry.record;
						if (!record || record.current) return;
						addRemoteNote(record, this.info.postId);
						node.classList.add("xns-preview-content");
						installPreviewFeatures(node);
					},
					onUnmount: (_node, entry) => {
						const record = entry.record;
						if (record && !record.current) releaseCommentNode(record);
					},
					onUpdate: updateThreadGeometry
				};
				if (!this.virtualizer) {
					this.restoreOriginal({ releaseRemote: false });
					this.list.classList.add("xns-preview-thread");
					this.virtualizer = createCommentVirtualizer({
						windowObj,
						documentObj,
						createElement,
						estimatedHeight: 135,
						overscanScreens: 2
					}).mount(this.list, virtualizerOptions);
				}
				this.virtualizer.setEntries(flattenReplyTree(this.records), virtualizerOptions);
				const loadedPages = this.loadedPages;
				const loading = this.loading || options.progressive;
				const pagination = formatPageStatus({
					loadedPages,
					totalPages: this.totalPages,
					failedPages: this.failedPages,
					challengePages: this.challengePages,
					truncated: this.truncated,
					loading: Boolean(loading) && this.hasRemotePages,
					commentCount: this.records.length
				});
				const detail = pagination.detail || "暂无分页信息";
				this.showStatus(`楼中楼已整理 · ${detail}`, pagination.tone, pagination.compact);
			}
			restoreOriginal(options = {}) {
				const list = this.list;
				if (!list) return;
				this.virtualizer?.destroy();
				this.virtualizer = null;
				list.classList.remove("xns-preview-thread");
				qsa(list, ".xns-reply-list, .xns-remote-note").forEach((node) => node.remove());
				this.originalChildren.forEach((node) => stripRenderArtifacts(node));
				while (list.firstChild) list.removeChild(list.firstChild);
				this.originalChildren.forEach((node) => list.appendChild(node));
				if (options.releaseRemote !== false) this.records.forEach(releaseCommentNode);
				this.statusNode?.remove();
				this.statusNode = null;
				this.loadingNode?.remove();
				this.loadingNode = null;
				if (appState.mode === "original") {
					this.toolbarStatusText = "原版评论";
					this.toolbarStatusTone = "";
					this.toolbarStatusDetail = "";
				} else {
					this.toolbarStatusText = "";
					this.toolbarStatusTone = "";
					this.toolbarStatusDetail = "";
				}
				this.updateToolbar();
			}
		};
	}
	var PostEnhancer = createPostPageController({
		documentObj: document,
		windowObj: window,
		appState: state,
		selectors: SELECTORS,
		maxPage: 50,
		findCommentList,
		createElement,
		qs,
		qsa,
		fetchHtml,
		parseHtml,
		getFloor,
		getCommentItems,
		sanitizeImportedNode,
		releaseCommentNode,
		getSsrState,
		getCurrentUserUid,
		getCommentRecord,
		collectDetachedPageRecords,
		fetchPostPages,
		flattenReplyTree,
		createCommentVirtualizer,
		prepareCommentRecord,
		updateThreadGeometry,
		addRemoteNote,
		installPreviewFeatures,
		formatPageStatus,
		updateSettings,
		getMaxPage,
		buildPostUrl
	});
	function createPreviewController({ windowObj, documentObj, state, selectors, maxPage, qs, qsa, createElement, clearElement, getPostInfo, buildPostUrl, sanitizeImportedNode, parseHtml, fetchHtml, getPageNumbers, collectPageRecords, loadPreviewRecords, buildPreviewPostNode, renderPreviewRecords, installPreviewFeatures, installPreviewScrollButtons, closeImageLightbox, closeModal, createCloseButton, createRefreshButton, createShareButton, openPreviewComposer }) {
		function currentModal() {
			return state.modal || null;
		}
		async function copyPreviewLink(url, setLabel) {
			const text = url?.href || "";
			if (!text) throw new Error("原帖链接不可用");
			if (windowObj.navigator?.clipboard?.writeText) await windowObj.navigator.clipboard.writeText(text);
			else {
				const input = documentObj.createElement("textarea");
				input.value = text;
				input.setAttribute("readonly", "");
				input.style.position = "fixed";
				input.style.opacity = "0";
				documentObj.body.appendChild(input);
				input.select();
				const copied = documentObj.execCommand?.("copy");
				input.remove();
				if (!copied) throw new Error("浏览器拒绝复制");
			}
			setLabel?.("已复制");
			windowObj.setTimeout(() => setLabel?.("分享"), 1800);
		}
		function getCanonicalPostUrl(url) {
			const info = getPostInfo(url?.href || "");
			if (!info) return url;
			return buildPostUrl(info.postId, 1) || url;
		}
		function getPreviewHeaderMeta(parsed) {
			const textOf = (node) => node?.textContent?.trim().replace(/\s+/g, " ").slice(0, 120) || "";
			const post = qs(parsed, ".nsk-post") || parsed;
			return {
				node: textOf(qs(post, "[data-node-name], .node-name, .node-title, .category-name")) || textOf(qsa(post, "a[href*=\"/node/\"], a[href*=\"/category/\"]").find((link) => textOf(link))),
				author: textOf(qs(post, ".nsk-content-meta-info a.author-name, .nsk-content-meta-info a[href*=\"/space/\"], a.author-name")),
				time: textOf(qs(post, ".nsk-content-meta-info time, .nsk-content-meta-info [datetime], time[datetime]")),
				replyCount: null
			};
		}
		function updatePreviewHeaderMeta(modal, meta) {
			if (!modal?.headerMeta) return;
			const values = {
				node: meta?.node || "",
				author: meta?.author || "",
				time: meta?.time || "",
				replies: Number.isFinite(meta?.replyCount) ? `${meta?.replyCount} 条回复` : ""
			};
			Object.entries(values).forEach(([key, value]) => {
				const item = modal.headerMeta[key];
				if (!item) return;
				item.value.textContent = value;
				item.item.hidden = !value;
			});
		}
		function renderPreviewSection(section, info, records, options = {}) {
			const onNodeMounted = options.onNodeMounted;
			renderPreviewRecords(section, info, records, {
				...options,
				onNodeMounted: (node, record) => {
					installPreviewFeatures(node);
					onNodeMounted?.(node, record);
				}
			});
		}
		function applyPreviewResult(modal, result) {
			if (!modal || !result) return;
			modal.previewRecords = Array.isArray(result.records) ? result.records : [];
			modal.loadedPages = result.loadedPages;
			modal.failedPages = Array.isArray(result.failedPages) ? result.failedPages : [];
			modal.challengePages = Array.isArray(result.challengePages) ? result.challengePages : [];
			modal.truncated = Boolean(result.truncated);
			modal.totalPages = result.totalPages;
			modal.pageLimit = result.pageLimit;
		}
		function createPreviewHeaderMeta() {
			const root = createElement("div", "xns-modal-meta");
			const items = {};
			[
				["node", "节点"],
				["author", "作者"],
				["time", "时间"],
				["replies", "回复"]
			].forEach(([key, label]) => {
				const item = createElement("span", "xns-modal-meta-item");
				item.hidden = true;
				item.append(createElement("span", "xns-modal-meta-label", label), createElement("span", "xns-modal-meta-value"));
				root.appendChild(item);
				items[key] = {
					item,
					value: item.lastElementChild
				};
			});
			return {
				root,
				items
			};
		}
		function buildPreviewContent(url, parsed, options = {}) {
			const wrapper = createElement("div", "xns-preview-content");
			const title = qs(parsed, selectors.postTitle)?.textContent?.trim() || "";
			const headerMeta = getPreviewHeaderMeta(parsed);
			const info = getPostInfo(url.href);
			const importedPost = info ? buildPreviewPostNode(parsed, info) : null;
			if (importedPost) wrapper.appendChild(importedPost);
			else {
				const importedContent = sanitizeImportedNode(qs(parsed, selectors.postContent));
				if (importedContent) wrapper.appendChild(importedContent);
				else wrapper.appendChild(createElement("p", "xns-status", "没有找到帖子正文。"));
			}
			if (!info) return {
				title,
				headerMeta,
				content: wrapper,
				hydrate: null
			};
			const currentRecords = collectPageRecords(info, parsed, info.page);
			headerMeta.replyCount = currentRecords.length;
			const knownPages = getPageNumbers(parsed, info.postId);
			const hasRemotePages = Array.from(knownPages).some((page) => page !== info.page);
			const section = createElement("section", "xns-preview-comments");
			section.appendChild(createElement("h3"));
			const thread = createElement("ul", "xns-preview-thread");
			section.appendChild(thread);
			renderPreviewSection(section, info, currentRecords, {
				loading: hasRemotePages,
				statusNode: options.statusNode,
				onRetry: options.onRetry
			});
			wrapper.appendChild(section);
			let progressiveTimer = 0;
			let pendingProgress = null;
			let renderedProgress = false;
			const renderProgress = (progress) => {
				if (!progress || !section.isConnected) return false;
				renderPreviewSection(section, info, progress.records, {
					...progress,
					statusNode: options.statusNode,
					onRetry: options.onRetry
				});
				return true;
			};
			const scheduleProgressiveRender = (progress) => {
				if (options.renderDetached === true) return;
				pendingProgress = progress;
				if (progressiveTimer) return;
				progressiveTimer = windowObj.setTimeout(() => {
					progressiveTimer = 0;
					const next = pendingProgress;
					pendingProgress = null;
					if (renderProgress(next)) renderedProgress = true;
				}, renderedProgress ? 500 : 300);
			};
			return {
				title,
				headerMeta,
				content: wrapper,
				hydrate: loadPreviewRecords(info, parsed, {
					noStore: options.noStore === true,
					allowCache: options.allowCache === true,
					initialRecords: currentRecords,
					signal: options.signal,
					onRecordsLoaded: scheduleProgressiveRender
				}).then((preview) => {
					if (progressiveTimer) windowObj.clearTimeout(progressiveTimer);
					progressiveTimer = 0;
					pendingProgress = null;
					if (section.isConnected || options.renderDetached === true) renderPreviewSection(section, info, preview.records, {
						...preview,
						statusNode: options.statusNode,
						onRetry: options.onRetry
					});
					return preview;
				})
			};
		}
		function getPreviewScrollOwners(body) {
			return qsa(body, ".xns-preview-post, .xns-preview-thread .content-item[data-comment-id], .xns-preview-thread .content-item[data-xns-floor]");
		}
		function getPreviewScrollOwner(node) {
			return node?.closest?.(".xns-preview-post, .xns-preview-thread .content-item[data-comment-id], .xns-preview-thread .content-item[data-xns-floor]") || null;
		}
		function getPreviewScrollCandidates(body) {
			const seen = new Set();
			const candidates = [];
			getPreviewScrollOwners(body).forEach((owner) => {
				[owner, ...qsa(owner, ":scope > .post-title, :scope > .nsk-content-meta-info, :scope > article.post-content > *, :scope > .post-content > *")].forEach((node) => {
					if (!node || seen.has(node) || getPreviewScrollOwner(node) !== owner) return;
					seen.add(node);
					candidates.push(node);
				});
			});
			return candidates;
		}
		function getPreviewChildPath(owner, node) {
			const path = [];
			let current = node;
			while (current && current !== owner) {
				const parent = current.parentElement;
				if (!parent) return [];
				const index = Array.from(parent.children).indexOf(current);
				if (index < 0) return [];
				path.unshift(index);
				current = parent;
			}
			return current === owner ? path : [];
		}
		function capturePreviewScroll(body) {
			const maxScrollTop = Math.max(0, body.scrollHeight - body.clientHeight);
			const snapshot = {
				scrollTop: body.scrollTop,
				maxScrollTop,
				ratio: maxScrollTop > 0 ? body.scrollTop / maxScrollTop : 0,
				atTop: body.scrollTop <= 3,
				atBottom: maxScrollTop - body.scrollTop <= 24,
				anchor: null
			};
			if (snapshot.atTop || snapshot.atBottom || maxScrollTop === 0) return snapshot;
			const bodyRect = body.getBoundingClientRect();
			const anchorLine = bodyRect.top + Math.min(12, Math.max(2, body.clientHeight * .03));
			const rows = getPreviewScrollCandidates(body).map((node) => ({
				node,
				rect: node.getBoundingClientRect()
			})).filter(({ rect }) => rect.height > 0 && rect.bottom > bodyRect.top && rect.top < bodyRect.bottom);
			const chosen = rows.filter(({ rect }) => rect.top <= anchorLine && rect.bottom > anchorLine).reduce((best, row) => !best || row.rect.top > best.rect.top ? row : best, null) || rows.filter(({ rect }) => rect.top > anchorLine).sort((left, right) => left.rect.top - right.rect.top)[0] || null;
			if (!chosen) return snapshot;
			const owner = getPreviewScrollOwner(chosen.node);
			if (!owner) return snapshot;
			const isPost = owner.matches(".xns-preview-post, [data-xns-target-type=\"post\"]");
			snapshot.anchor = {
				isPost,
				commentId: isPost ? "" : owner.getAttribute("data-comment-id") || "",
				floor: owner.getAttribute("data-xns-floor") || "",
				path: getPreviewChildPath(owner, chosen.node),
				tagName: chosen.node.tagName,
				offset: chosen.rect.top - bodyRect.top
			};
			return snapshot;
		}
		function findPreviewScrollOwner(body, anchor) {
			if (anchor.isPost) return qs(body, ".xns-preview-post, [data-xns-target-type=\"post\"]");
			if (anchor.commentId) {
				const byCommentId = qs(body, `.xns-preview-thread .content-item[data-comment-id="${CSS.escape(anchor.commentId)}"]`);
				if (byCommentId) return byCommentId;
			}
			if (anchor.floor) return qs(body, `.xns-preview-thread .content-item[data-xns-floor="${CSS.escape(anchor.floor)}"]`);
			return null;
		}
		function resolvePreviewScrollAnchor(body, anchor) {
			const owner = findPreviewScrollOwner(body, anchor);
			if (!owner) return null;
			let node = owner;
			for (const index of anchor.path || []) {
				node = node?.children?.[index] || null;
				if (!node) return owner;
			}
			return !anchor.tagName || node.tagName === anchor.tagName ? node : owner;
		}
		function restorePreviewScroll(body, snapshot) {
			if (!snapshot) return;
			const maxScrollTop = Math.max(0, body.scrollHeight - body.clientHeight);
			if (snapshot.atTop) {
				body.scrollTop = 0;
				return;
			}
			if (snapshot.atBottom) {
				body.scrollTop = maxScrollTop;
				return;
			}
			const anchorInfo = snapshot.anchor;
			const anchor = anchorInfo ? resolvePreviewScrollAnchor(body, anchorInfo) : null;
			if (anchor && anchorInfo) {
				const currentOffset = anchor.getBoundingClientRect().top - body.getBoundingClientRect().top;
				const targetScrollTop = body.scrollTop + currentOffset - anchorInfo.offset;
				body.scrollTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));
				return;
			}
			const proportional = Number.isFinite(snapshot.ratio) ? snapshot.ratio * maxScrollTop : snapshot.scrollTop;
			body.scrollTop = Math.max(0, Math.min(proportional, maxScrollTop));
		}
		function stabilizePreviewScroll(modal, snapshot, generation) {
			modal.refreshScrollCleanup?.();
			const body = modal.body;
			let active = true;
			let frame = 0;
			const timers = [];
			const imageHandlers = [];
			const apply = () => {
				frame = 0;
				if (!active || currentModal() !== modal || modal.loadGeneration !== generation) return;
				restorePreviewScroll(body, snapshot);
			};
			const schedule = () => {
				if (!active || frame) return;
				frame = windowObj.requestAnimationFrame(apply);
			};
			const cleanup = () => {
				if (!active) return;
				active = false;
				if (frame) windowObj.cancelAnimationFrame(frame);
				timers.forEach((timer) => windowObj.clearTimeout(timer));
				resizeObserver?.disconnect();
				imageHandlers.forEach(({ image, done }) => {
					image.removeEventListener("load", done);
					image.removeEventListener("error", done);
				});
				[
					"wheel",
					"touchstart",
					"pointerdown",
					"keydown"
				].forEach((name) => modal.overlay.removeEventListener(name, cleanup, true));
				if (modal.refreshScrollCleanup === cleanup) modal.refreshScrollCleanup = null;
			};
			const resizeObserver = windowObj.ResizeObserver ? new windowObj.ResizeObserver(schedule) : null;
			resizeObserver?.observe(body.firstElementChild || body);
			qsa(body, "img").forEach((image) => {
				if (image.complete) return;
				const done = () => schedule();
				imageHandlers.push({
					image,
					done
				});
				image.addEventListener("load", done, { once: true });
				image.addEventListener("error", done, { once: true });
			});
			[
				"wheel",
				"touchstart",
				"pointerdown",
				"keydown"
			].forEach((name) => modal.overlay.addEventListener(name, cleanup, {
				capture: true,
				passive: true
			}));
			[
				0,
				60,
				180,
				420,
				900,
				1400
			].forEach((delay) => timers.push(windowObj.setTimeout(schedule, delay)));
			timers.push(windowObj.setTimeout(cleanup, 1800));
			modal.refreshScrollCleanup = cleanup;
			restorePreviewScroll(body, snapshot);
		}
		function showPreviewLoadError(modal, error) {
			clearElement(modal.body);
			const toolbarStatus = qs(modal.dialog, ".xns-modal-toolbar-status");
			if (toolbarStatus) {
				toolbarStatus.className = "xns-modal-toolbar-status xns-preview-status is-failed";
				toolbarStatus.hidden = false;
				const detail = error?.message || "网络错误";
				toolbarStatus.textContent = "预览加载失败";
				toolbarStatus.title = detail;
			}
			modal.body.appendChild(createElement("p", "xns-status", `预览加载失败：${error?.message || "网络错误"}`));
			if (modal.fallbackLink) {
				const link = createElement("a", "", "在原页面打开");
				link.href = modal.fallbackLink.href;
				link.target = "_blank";
				link.rel = "noopener noreferrer";
				modal.body.appendChild(link);
			}
		}
		function showPreviewRefreshError(modal, error) {
			const toolbarStatus = qs(modal.dialog, ".xns-modal-toolbar-status");
			if (toolbarStatus) {
				toolbarStatus.className = "xns-modal-toolbar-status xns-preview-status xns-refresh-status is-failed";
				toolbarStatus.hidden = false;
				const detail = error?.message || "网络错误";
				toolbarStatus.textContent = `刷新失败，保留当前内容 · ${detail}`;
				toolbarStatus.title = detail;
			}
		}
		async function syncPreviewReply(modal) {
			if (!modal || currentModal() !== modal) return false;
			if (modal.loading) {
				modal.pendingReplySync = true;
				return false;
			}
			if (modal.replySyncPromise) return modal.replySyncPromise;
			const info = getPostInfo(modal.url?.href || "");
			const seed = modal.previewSeed;
			if (!info || !seed) return false;
			const knownPages = getPageNumbers(seed, info.postId);
			const discoveredLastPage = knownPages.size ? Math.max(...knownPages) : info.page;
			const lastPage = Math.max(1, Number(modal.totalPages) || discoveredLastPage || info.page || 1);
			const pages = Array.from(new Set([lastPage, lastPage + 1]));
			const controller = windowObj.AbortController ? new windowObj.AbortController() : null;
			modal.replySyncController = controller;
			modal.replySyncing = true;
			const promise = (async () => {
				const additions = [];
				let successfulReads = 0;
				for (const page of pages) {
					if (currentModal() !== modal) return false;
					try {
						const parsed = parseHtml((await fetchHtml(buildPostUrl(info.postId, page), {
							noStore: true,
							allowCache: false,
							signal: controller?.signal
						})).html);
						additions.push(...collectPageRecords(info, parsed, page));
						successfulReads += 1;
					} catch {}
				}
				if (currentModal() !== modal) return false;
				if (successfulReads === 0) return false;
				modal.previewRecords = mergeCommentRecords(modal.previewRecords, additions);
				const section = qs(modal.body, ".xns-preview-comments");
				if (section) renderPreviewSection(section, info, modal.previewRecords, {
					loadedPages: modal.loadedPages,
					failedPages: modal.failedPages,
					challengePages: modal.challengePages,
					truncated: modal.truncated,
					totalPages: modal.totalPages,
					pageLimit: modal.pageLimit,
					statusNode: modal.toolbarStatus,
					loading: false,
					onRetry: () => {
						if (currentModal() === modal && !modal.loading) retryPreviewPages(modal);
					}
				});
				updatePreviewHeaderMeta(modal, {
					node: modal.headerMeta?.node?.value?.textContent || "",
					author: modal.headerMeta?.author?.value?.textContent || "",
					time: modal.headerMeta?.time?.value?.textContent || "",
					replyCount: modal.previewRecords.length
				});
				return true;
			})().catch(() => false);
			modal.replySyncPromise = promise;
			try {
				return await promise;
			} finally {
				if (modal.replySyncPromise === promise) modal.replySyncPromise = null;
				if (modal.replySyncController === controller) modal.replySyncController = null;
				modal.replySyncing = false;
			}
		}
		function getPreviewFailedPages(modal) {
			return Array.from(new Set((Array.isArray(modal?.failedPages) ? modal.failedPages : []).map((page) => Number(page)).filter((page) => Number.isInteger(page) && page >= 1))).sort((a, b) => a - b);
		}
		async function retryPreviewPages(modal) {
			if (!modal || modal.loading) return false;
			const retryPages = getPreviewFailedPages(modal);
			const info = getPostInfo(modal.url?.href || "");
			const section = qs(modal.body, ".xns-preview-comments");
			if (!retryPages.length || !info || !section || !modal.previewSeed) return false;
			const requestController = windowObj.AbortController ? new windowObj.AbortController() : null;
			modal.requestController?.abort();
			modal.requestController = requestController;
			modal.loading = true;
			const refresh = qs(modal.dialog, ".xns-refresh-post");
			const toolbarStatus = qs(modal.dialog, ".xns-modal-toolbar-status");
			refresh?.classList.add("xns-action-pending");
			refresh?.setAttribute("aria-busy", "true");
			if (toolbarStatus) {
				toolbarStatus.className = "xns-modal-toolbar-status xns-preview-status is-loading";
				toolbarStatus.hidden = false;
				toolbarStatus.removeAttribute("title");
				toolbarStatus.textContent = `正在重试 ${retryPages.length} 个失败分页…`;
			}
			const pageLimit = Math.min(maxPage, Math.max(1, Number(modal.pageLimit) || maxPage));
			const totalPages = Math.max(1, Number(modal.totalPages) || pageLimit);
			const targetPages = Math.min(pageLimit, totalPages);
			const loadedPages = Array.from({ length: targetPages }, (_, index) => index + 1).filter((page) => !retryPages.includes(page));
			const retryAgain = () => {
				if (currentModal() === modal && !modal.loading) retryPreviewPages(modal);
			};
			const renderProgress = (progress, loading) => {
				if (currentModal() !== modal || !progress) return;
				modal.failedPages = [...progress.failedPages || []];
				modal.totalPages = progress.totalPages || modal.totalPages;
				modal.pageLimit = progress.pageLimit || modal.pageLimit;
				const currentLimit = Math.min(maxPage, Math.max(1, Number(modal.pageLimit) || maxPage));
				const currentTotal = Math.max(1, Number(modal.totalPages) || currentLimit);
				modal.loadedPages = Math.max(0, Math.min(currentLimit, currentTotal) - modal.failedPages.length);
				modal.challengePages = [...progress.challengePages || []];
				renderPreviewSection(section, info, progress.records, {
					...progress,
					loadedPages: modal.loadedPages,
					statusNode: toolbarStatus,
					loading,
					onRetry: retryAgain
				});
			};
			try {
				const preview = await loadPreviewRecords(info, modal.previewSeed, {
					noStore: true,
					allowCache: false,
					pageLimit,
					initialRecords: modal.previewRecords || [],
					onlyPages: retryPages,
					initialLoadedPages: loadedPages,
					initialFailedPages: retryPages,
					initialChallengePages: (modal.challengePages || []).filter((page) => retryPages.includes(Number(page))),
					signal: requestController?.signal,
					onRecordsLoaded: (progress) => renderProgress(progress, true)
				});
				if (currentModal() !== modal) return false;
				applyPreviewResult(modal, preview);
				renderProgress({
					...preview,
					records: preview.records
				}, false);
				updatePreviewHeaderMeta(modal, {
					node: modal.headerMeta?.node?.value?.textContent || "",
					author: modal.headerMeta?.author?.value?.textContent || "",
					time: modal.headerMeta?.time?.value?.textContent || "",
					replyCount: preview.records.length
				});
				return true;
			} catch (error) {
				if (isAbortError(error)) return false;
				if (currentModal() === modal) showPreviewRefreshError(modal, error);
				return false;
			} finally {
				if (modal.requestController === requestController) modal.requestController = null;
				modal.loading = false;
				refresh?.classList.remove("xns-action-pending");
				refresh?.removeAttribute("aria-busy");
			}
		}
		async function loadPreviewModal(modal, loadingText, options = {}) {
			if (!modal || modal.loading) return false;
			const preserveContent = Boolean(options.preserveContent);
			const fresh = preserveContent || options.noStore === true;
			const requestController = windowObj.AbortController ? new windowObj.AbortController() : null;
			modal.requestController?.abort();
			modal.requestController = requestController;
			modal.refreshScrollCleanup?.();
			modal.loading = true;
			const generation = (modal.loadGeneration || 0) + 1;
			modal.loadGeneration = generation;
			const refresh = qs(modal.dialog, ".xns-refresh-post");
			const toolbarStatus = qs(modal.dialog, ".xns-modal-toolbar-status");
			refresh?.classList.add("xns-action-pending");
			refresh?.setAttribute("aria-busy", "true");
			if (toolbarStatus) {
				toolbarStatus.className = "xns-modal-toolbar-status xns-preview-status is-loading";
				toolbarStatus.hidden = false;
				toolbarStatus.removeAttribute("title");
				toolbarStatus.textContent = preserveContent ? "正在刷新…" : "正在读取…";
			}
			closeImageLightbox();
			if (!preserveContent) {
				modal.body.scrollTop = 0;
				destroyVirtualLists(modal.body);
				clearElement(modal.body);
				modal.body.appendChild(createElement("p", "xns-loading", loadingText));
			}
			let pendingContent = null;
			const discardPendingContent = () => {
				if (pendingContent && !pendingContent.isConnected) destroyVirtualLists(pendingContent);
				pendingContent = null;
			};
			try {
				const parsed = parseHtml((await fetchHtml(modal.url, {
					noStore: fresh,
					allowCache: !fresh,
					signal: requestController?.signal
				})).html);
				modal.previewSeed = parsed;
				const preview = buildPreviewContent(modal.url, parsed, {
					noStore: fresh,
					allowCache: !fresh,
					renderDetached: preserveContent,
					signal: requestController?.signal,
					statusNode: toolbarStatus,
					onRetry: () => {
						if (currentModal() === modal && !modal.loading) retryPreviewPages(modal);
					}
				});
				pendingContent = preview.content;
				let hydratedPreview = null;
				if (preserveContent && preview.hydrate) hydratedPreview = await preview.hydrate;
				if (currentModal() !== modal || modal.loadGeneration !== generation) {
					discardPendingContent();
					return false;
				}
				const scrollSnapshot = preserveContent ? capturePreviewScroll(modal.body) : null;
				modal.title.textContent = preview.title || "NodeSeek 帖子预览";
				updatePreviewHeaderMeta(modal, preview.headerMeta);
				destroyVirtualLists(modal.body);
				clearElement(modal.body);
				modal.body.appendChild(preview.content);
				pendingContent = null;
				if (modal.composer && !modal.composer.isConnected) modal.body.appendChild(modal.composer);
				const previewPost = qs(modal.body, ".xns-preview-post");
				if (previewPost) installPreviewFeatures(previewPost);
				if (!preserveContent && preview.hydrate) {
					hydratedPreview = await preview.hydrate;
					if (currentModal() !== modal || modal.loadGeneration !== generation) return false;
				}
				updatePreviewHeaderMeta(modal, {
					...preview.headerMeta,
					replyCount: hydratedPreview?.records?.length ?? preview.headerMeta?.replyCount
				});
				if (hydratedPreview) {
					modal.previewSeed = parsed;
					applyPreviewResult(modal, hydratedPreview);
				}
				if (preserveContent) stabilizePreviewScroll(modal, scrollSnapshot, generation);
			} catch (error) {
				discardPendingContent();
				if (!isAbortError(error) && currentModal() === modal && modal.loadGeneration === generation) {
					if (preserveContent) showPreviewRefreshError(modal, error);
					else showPreviewLoadError(modal, error);
				}
			} finally {
				if (modal.requestController === requestController) modal.requestController = null;
				modal.loading = false;
				refresh?.classList.remove("xns-action-pending");
				refresh?.removeAttribute("aria-busy");
				if (modal.pendingReplySync && currentModal() === modal) {
					modal.pendingReplySync = false;
					windowObj.setTimeout(() => {
						syncPreviewReply(modal);
					}, 0);
				}
			}
			return true;
		}
		function refreshPreviewModal() {
			const modal = currentModal();
			if (!modal || modal.loading || modal.replySyncing) return;
			loadPreviewModal(modal, "正在刷新帖子…", { preserveContent: true });
		}
		function openPreviewModal(url, fallbackLink) {
			closeModal();
			const fetchUrl = url.search || url.hash ? new URL(url.pathname, url.origin) : url;
			const shareUrl = getCanonicalPostUrl(fetchUrl);
			const overlay = createElement("div", "xns-overlay");
			overlay.tabIndex = -1;
			overlay.addEventListener("click", (event) => {
				if (event.target === overlay) closeModal();
			});
			const dialog = createElement("section", "xns-modal");
			dialog.setAttribute("role", "dialog");
			dialog.setAttribute("aria-modal", "true");
			const header = createElement("header", "xns-modal-header");
			const heading = createElement("div", "xns-modal-heading");
			const title = createElement("h2", "xns-modal-title", "正在加载帖子…");
			const headerMeta = createPreviewHeaderMeta();
			heading.append(title, headerMeta.root);
			const actions = createElement("div", "xns-modal-actions");
			const replyPost = createElement("button", "xns-modal-reply", "回复帖子");
			replyPost.type = "button";
			replyPost.title = "回复帖子";
			replyPost.addEventListener("click", () => openPreviewComposer("post-reply", null));
			const original = createElement("a", "xns-modal-original", "打开原帖");
			original.href = url.href;
			original.target = "_blank";
			original.rel = "noopener noreferrer";
			original.title = "在新标签打开原帖";
			const share = createShareButton(({ setLabel }) => {
				copyPreviewLink(shareUrl, setLabel).catch(() => {
					setLabel("复制失败");
					windowObj.setTimeout(() => setLabel("分享"), 1800);
				});
			});
			const close = createCloseButton(closeModal);
			actions.append(replyPost, original, share, close);
			header.append(heading, actions);
			const toolbar = createElement("div", "xns-modal-toolbar");
			toolbar.setAttribute("role", "toolbar");
			toolbar.setAttribute("aria-label", "预览工具");
			const toolbarStatus = createElement("span", "xns-modal-toolbar-status xns-preview-status", "准备读取…");
			toolbar.append(toolbarStatus, createRefreshButton(() => {
				refreshPreviewModal();
			}));
			const composerHost = createElement("div", "xns-preview-composer-host");
			composerHost.hidden = true;
			const body = createElement("div", "xns-modal-body");
			body.appendChild(createElement("p", "xns-loading", "正在读取帖子内容…"));
			dialog.append(header, toolbar, composerHost);
			dialog.appendChild(body);
			const scrollCleanup = installPreviewScrollButtons(dialog, body);
			overlay.appendChild(dialog);
			documentObj.body.appendChild(overlay);
			documentObj.documentElement.style.overflow = "hidden";
			const modalState = {
				overlay,
				dialog,
				body,
				composerHost,
				title,
				url: fetchUrl,
				fallbackLink: fallbackLink || null,
				postId: getPostInfo(fetchUrl.href)?.postId || "",
				composer: null,
				scrollCleanup,
				headerMeta: headerMeta.items,
				loading: false,
				loadGeneration: 0,
				requestController: null,
				replySyncController: null,
				replySyncPromise: null,
				replySyncing: false,
				pendingReplySync: false,
				toolbarStatus,
				previewSeed: null,
				previewRecords: [],
				loadedPages: 0,
				failedPages: [],
				challengePages: [],
				truncated: false,
				totalPages: null,
				pageLimit: maxPage,
				refresh: () => refreshPreviewModal(),
				syncReply: () => syncPreviewReply(modalState)
			};
			state.modal = modalState;
			overlay.focus();
			loadPreviewModal(currentModal(), "正在读取帖子内容…");
		}
		return Object.freeze({
			buildPreviewContent,
			loadPreviewModal,
			refreshPreviewModal,
			syncPreviewReply,
			openPreviewModal
		});
	}
	var xnsPreviewController = createPreviewController({
		windowObj: window,
		documentObj: document,
		state,
		selectors: SELECTORS,
		maxPage: 50,
		qs,
		qsa,
		createElement,
		clearElement,
		getPostInfo,
		buildPostUrl,
		sanitizeImportedNode,
		parseHtml,
		fetchHtml,
		getPageNumbers,
		collectPageRecords,
		loadPreviewRecords,
		buildPreviewPostNode,
		renderPreviewRecords,
		installPreviewFeatures,
		installPreviewScrollButtons,
		closeImageLightbox,
		closeModal,
		createCloseButton,
		createRefreshButton,
		createShareButton,
		openPreviewComposer
	});
	function openPreviewModal(...args) {
		return xnsPreviewController.openPreviewModal(...args);
	}
	function createPreviewEntryController({ location, parseSameOriginUrl, getPostInfo, openPreviewModal }) {
		const titleSelectors = [
			"h3 a[href]",
			".post-item > a[href]",
			".post-item h3 a[href]",
			".post-list-item > a[href]",
			".post-list-item h3 a[href]",
			".post-list-item .post-title a[href]",
			".topic-item h3 a[href]",
			".topic-title a[href]"
		];
		function isListTitle(link) {
			if (!link?.matches?.(titleSelectors.join(", "))) return false;
			return Boolean(link.closest("main, .post-list, .post-item, .post-list-item, .topic-item, .topic-title, h3"));
		}
		function handle(event) {
			if (event.defaultPrevented || event.button !== 0) return;
			if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			const target = event.target;
			if (getPostInfo(location.href) || target?.closest?.(".xns-overlay")) return;
			const link = target?.closest?.("a[href]") || null;
			if (!link || !isListTitle(link)) return;
			const url = parseSameOriginUrl(link.getAttribute("href") || "");
			if (!url || !getPostInfo(url.href)) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			openPreviewModal(url, link);
		}
		return Object.freeze({
			handle,
			isListTitle
		});
	}
	function createFloorNavigationController({ enabled, handleFloorClick }) {
		function handle(event) {
			if (!enabled || event.defaultPrevented) return;
			handleFloorClick(event);
		}
		return Object.freeze({ handle });
	}
	function createFloorNavigation({ windowObj, documentObj, selectors, enabled, parseSameOriginUrl, getPostInfo, safePositiveInt }) {
		function scrollToFloor(floor) {
			let target = documentObj.querySelector(`[data-xns-floor="${CSS.escape(String(floor))}"]`);
			if (!target) {
				const virtualLists = Array.from(documentObj.querySelectorAll(".xns-virtual-list"));
				for (const list of virtualLists) {
					target = list.__xnsVirtualizer?.scrollToFloor(floor) || null;
					if (target) break;
				}
			}
			if (!target) return false;
			const element = target;
			element.scrollIntoView({
				behavior: "smooth",
				block: "center"
			});
			element.classList.remove("xns-floor-highlight");
			windowObj.requestAnimationFrame(() => element.classList.add("xns-floor-highlight"));
			return true;
		}
		function handleFloorClick(event) {
			const link = event.target?.closest?.("a[href]") || null;
			if (!link || !link.closest(selectors.commentContainer) || link.closest(".xns-remote-floor-link")) return;
			const rawHref = link.getAttribute("href") || "";
			const directMatch = /^#([1-9]\d*)$/.exec(rawHref);
			const linkedUrl = directMatch ? null : parseSameOriginUrl(rawHref);
			const linkedInfo = linkedUrl ? getPostInfo(linkedUrl.href) : null;
			if (linkedInfo && enabled && linkedInfo.postId !== getPostInfo(windowObj.location.href)?.postId) return;
			const match = directMatch || (linkedUrl ? /^#([1-9]\d*)$/.exec(linkedUrl.hash || "") : null);
			if (!match) return;
			const floor = safePositiveInt(match[1]);
			if (floor === null || !scrollToFloor(floor)) return;
			event.preventDefault();
			event.stopImmediatePropagation();
		}
		return Object.freeze({
			scrollToFloor,
			handleFloorClick
		});
	}
	function createFloorNavigationFeature(options) {
		return { handle: createFloorNavigation(options).handleFloorClick };
	}
	var xnsFloorNavigation = createFloorNavigationFeature({
		windowObj: window,
		documentObj: document,
		selectors: SELECTORS,
		enabled: Boolean(pageInfo),
		parseSameOriginUrl,
		getPostInfo,
		safePositiveInt
	});
	var handleFloorClick = (event) => xnsFloorNavigation.handle(event);
	function createSelect(options, initialValue, onChange) {
		const select = document.createElement("select");
		for (let i = 0; i < options.length; i += 1) {
			const [value, label] = options[i];
			const option = document.createElement("option");
			option.value = value;
			option.textContent = label;
			select.appendChild(option);
		}
		select.value = initialValue;
		select.addEventListener("change", () => onChange(select.value));
		return select;
	}
	function createField(label, control, note) {
		const field = createElement("label", "xns-settings-field");
		field.appendChild(createElement("span", "xns-settings-label", label));
		field.appendChild(control);
		if (note) field.appendChild(createElement("small", "xns-settings-note", note));
		return field;
	}
	function mountSettingsPanel(host, { initialValues, onChange, onReset, onClose }) {
		const section = createElement("section", "xns-settings-panel");
		section.setAttribute("role", "dialog");
		section.setAttribute("aria-modal", "true");
		section.setAttribute("aria-labelledby", "xns-settings-title");
		const header = createElement("header", "xns-settings-header");
		const title = createElement("h2", "", "预览设置");
		title.id = "xns-settings-title";
		const closeButton = createElement("button", "xns-settings-close", "×");
		closeButton.type = "button";
		closeButton.title = "关闭设置";
		closeButton.setAttribute("aria-label", "关闭设置");
		closeButton.addEventListener("click", onClose);
		header.append(title, closeButton);
		let modeSelect;
		let maxPagesSelect;
		let densitySelect;
		let themeSelect;
		const syncValues = (values) => {
			modeSelect.value = values.mode;
			maxPagesSelect.value = String(values.maxPages);
			densitySelect.value = values.density;
			themeSelect.value = values.theme;
		};
		const apply = (patch) => syncValues(onChange(patch));
		modeSelect = createSelect([["thread", "楼中楼"], ["original", "原版评论"]], initialValues.mode, (value) => apply({ mode: value === "original" ? "original" : "thread" }));
		maxPagesSelect = createSelect([
			10,
			20,
			25,
			30,
			50
		].map((pages) => [String(pages), `${pages} 页`]), String(initialValues.maxPages), (value) => apply({ maxPages: Number(value) }));
		densitySelect = createSelect([["comfortable", "舒适"], ["compact", "紧凑"]], initialValues.density, (value) => apply({ density: value === "compact" ? "compact" : "comfortable" }));
		themeSelect = createSelect([["auto", "跟随 NodeSeek"], ["dark", "深色"]], initialValues.theme, (value) => apply({ theme: value === "dark" ? "dark" : "auto" }));
		const form = createElement("div", "xns-settings-form");
		form.append(createField("默认评论布局", modeSelect, "只影响帖子详情页，切换会立即生效。"), createField("自动读取页数", maxPagesSelect, "最多 50 页；修改后在下次刷新或打开帖子时生效。"), createField("评论密度", densitySelect), createField("主题", themeSelect));
		const actions = createElement("footer", "xns-settings-actions");
		const resetButton = createElement("button", "", "恢复默认");
		resetButton.type = "button";
		resetButton.addEventListener("click", () => syncValues(onReset()));
		const doneButton = createElement("button", "xns-settings-primary", "完成");
		doneButton.type = "button";
		doneButton.addEventListener("click", onClose);
		actions.append(resetButton, doneButton);
		section.append(header, form, actions);
		host.appendChild(section);
		closeButton.focus();
		return () => {
			section.remove();
		};
	}
	function closeSettings() {
		const panel = state.settingsPanel;
		panel?.unmount?.();
		panel?.overlay?.remove();
		state.settingsPanel = null;
	}
	function openSettings() {
		closeSettings();
		if (!document.body) {
			document.addEventListener("DOMContentLoaded", openSettings, { once: true });
			return;
		}
		const overlay = createElement("div", "xns-settings-overlay");
		overlay.tabIndex = -1;
		overlay.addEventListener("click", (event) => {
			if (event.target === overlay) closeSettings();
		});
		document.body.appendChild(overlay);
		const apply = (update) => {
			const previousMode = state.mode;
			const next = update();
			if (next.mode !== previousMode) state.post?.setMode?.(next.mode);
			return next;
		};
		state.settingsPanel = {
			overlay,
			close: closeSettings,
			unmount: mountSettingsPanel(overlay, {
				initialValues: getSettings(),
				onChange: (patch) => apply(() => updateSettings(patch)),
				onReset: () => apply(resetSettings),
				onClose: closeSettings
			})
		};
	}
	function registerSettingsMenu() {
		if (typeof GM_registerMenuCommand !== "function") return false;
		try {
			GM_registerMenuCommand("NodeSeek 评论预览：打开设置", openSettings);
			return true;
		} catch {
			return false;
		}
	}
	var XNS_PREVIEW_SHELL_STYLES = `
      @keyframes xns-fade-in { from { opacity:0; } to { opacity:1; } }
      @keyframes xns-modal-in { from { opacity:0; transform:translateY(10px) scale(.985); } to { opacity:1; transform:none; } }
      @keyframes xns-spin { to { transform:rotate(360deg); } }
      .xns-overlay { position:fixed; z-index:2147483000; inset:0; display:flex; align-items:center; justify-content:center; padding:clamp(12px,2.4vh,26px) clamp(20px,4.5vw,96px); background:var(--xns-backdrop); backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); animation:xns-fade-in .15s ease-out; }
      .xns-modal { position:relative; display:flex; flex-direction:column; width:min(1040px,100%); height:100%; max-height:100%; overflow:hidden; border-radius:14px; color:var(--xns-text); background:var(--xns-surface); box-shadow:var(--xns-modal-shadow); font-family:var(--xns-font-sans); animation:xns-modal-in .18s cubic-bezier(.16,1,.3,1); }
      .xns-modal-header { display:flex; align-items:center; gap:16px; padding:14px 20px 12px; border-bottom:1px solid var(--xns-divider); }
      .xns-modal-heading { flex:1; min-width:0; }
      .xns-modal-title { min-width:0; overflow:hidden; margin:0; font-size:17px; font-weight:650; line-height:1.35; letter-spacing:-.015em; text-overflow:ellipsis; white-space:nowrap; }
      .xns-modal-meta { display:flex; align-items:center; flex-wrap:wrap; gap:5px 8px; margin-top:6px; color:var(--xns-muted); font:11.5px/1.2 var(--xns-font-sans); }
      .xns-modal-meta-item { display:inline-flex; align-items:center; gap:4px; min-width:0; padding:2px 8px; border-radius:999px; background:var(--xns-accent-soft); }
      .xns-modal-meta-item[hidden] { display:none; }
      .xns-modal-meta-label { color:var(--xns-subtle); }
      .xns-modal-meta-value { max-width:22em; overflow:hidden; color:var(--xns-text); font-weight:500; text-overflow:ellipsis; white-space:nowrap; }
      .xns-modal-actions { display:flex; align-items:center; gap:6px; flex:0 0 auto; }
      .xns-modal-actions .xns-modal-tool { margin-left:0; }
      .xns-modal-header a, .xns-modal-header .xns-modal-reply, .xns-modal-close { display:inline-flex; align-items:center; justify-content:center; height:30px; padding:0 11px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:var(--xns-surface-muted); cursor:pointer; text-decoration:none; font:500 12px/1 var(--xns-font-sans); transition:background-color .15s ease,border-color .15s ease,color .15s ease,transform .1s ease; }
      .xns-modal-header .xns-modal-reply { border-color:var(--xns-accent-border); color:var(--xns-accent-strong); background:var(--xns-accent-tint); font-weight:600; }
      .xns-modal-header .xns-modal-reply:hover, .xns-modal-header .xns-modal-reply:focus-visible { border-color:var(--xns-accent-strong); color:#fff; background:var(--xns-accent-strong); outline:none; }
      .xns-modal-header a:hover, .xns-modal-header a:focus-visible, .xns-modal-close:hover, .xns-modal-close:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-accent-soft); outline:none; }
      .xns-modal-header a:active, .xns-modal-header .xns-modal-reply:active, .xns-modal-close:active, .xns-modal-tool:active { transform:scale(.97); }
      .xns-modal-close { width:30px; padding:0; font-size:18px; font-weight:400; color:var(--xns-muted); }
      .xns-modal-close:hover, .xns-modal-close:focus-visible { color:var(--xns-danger); border-color:rgba(207,34,46,.3); background:rgba(207,34,46,.08); }
      .xns-modal-toolbar { display:flex; align-items:center; gap:10px; min-height:38px; padding:6px 20px; border-bottom:1px solid var(--xns-divider); color:var(--xns-muted); background:var(--xns-surface-muted); font:12px/1.3 var(--xns-font-sans); }
      .xns-modal-toolbar-status { display:inline-flex; flex:1 1 auto; align-items:center; min-width:0; gap:6px; overflow:hidden; color:var(--xns-muted); white-space:nowrap; text-overflow:ellipsis; }
      .xns-modal-toolbar-status > span { min-width:0; overflow:hidden; text-overflow:ellipsis; }
      .xns-preview-status.is-loading::before { width:9px; height:9px; flex:0 0 9px; border:2px solid var(--xns-accent-border); border-top-color:var(--xns-accent); border-radius:50%; content:""; animation:xns-spin .85s linear infinite; }
      .xns-preview-status.is-failed { color:var(--xns-danger); }
      .xns-preview-status.is-truncated { color:var(--xns-warning); }
      .xns-preview-status > span + span::before { margin:0 5px 0 2px; color:var(--xns-subtle); content:"·"; }
      .xns-inline-retry { padding:3px 9px; border:1px solid rgba(207,34,46,.35); border-radius:999px; color:var(--xns-danger); background:var(--xns-surface); cursor:pointer; font:500 11.5px/1.2 var(--xns-font-sans); transition:background-color .15s ease,border-color .15s ease; }
      .xns-inline-retry:hover, .xns-inline-retry:focus-visible { border-color:var(--xns-danger); background:rgba(207,34,46,.08); outline:none; }
      .xns-modal-tool { display:inline-flex; align-items:center; justify-content:center; gap:5px; height:30px; margin-left:auto; padding:0 10px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-muted); background:var(--xns-surface); cursor:pointer; font:500 12px/1 var(--xns-font-sans); transition:background-color .15s ease,border-color .15s ease,color .15s ease,transform .1s ease; }
      .xns-modal-toolbar .xns-modal-tool { height:26px; padding:0 9px; border-radius:7px; }
      .xns-modal-tool:hover, .xns-modal-tool:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-accent-tint); outline:none; }
      .xns-modal-tool svg { width:13.5px; height:13.5px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
      .xns-refresh-post.xns-action-pending svg { animation:xns-spin .85s linear infinite; }
      .xns-modal-body { flex:1 1 auto; min-height:0; overflow:auto; padding:clamp(12px,2vw,20px) clamp(14px,2.2vw,24px); color:var(--xns-text); scrollbar-width:thin; scrollbar-color:var(--xns-scroll-thumb) transparent; }
      .xns-modal-body::-webkit-scrollbar { width:7px; height:7px; }
      .xns-modal-body::-webkit-scrollbar-track { background:transparent; }
      .xns-modal-body::-webkit-scrollbar-thumb { border-radius:999px; background:var(--xns-scroll-thumb); }
      .xns-modal-body::-webkit-scrollbar-thumb:hover { background:var(--xns-scroll-thumb-hover); }
      .xns-preview-composer-host { flex:0 0 auto; padding:0 20px; border-bottom:1px solid var(--xns-divider); background:var(--xns-surface-muted); }
      .xns-preview-composer-host[hidden] { display:none; }
      .xns-preview-composer-host > .xns-preview-composer { margin:0; padding:12px 0; border:0; border-radius:0; background:transparent; }
      .xns-modal-body img { max-width:100%; height:auto; border-radius:6px; }
      .xns-preview-scroll-btns { position:absolute; top:50%; right:12px; bottom:auto; display:flex; flex-direction:column; gap:8px; z-index:3; transform:translateY(-50%); transition:opacity .25s ease; pointer-events:none; }
      .xns-scroll-btn { position:relative; box-sizing:border-box !important; width:36px !important; min-width:36px !important; max-width:36px !important; height:36px !important; min-height:36px !important; max-height:36px !important; flex:0 0 36px; padding:0 !important; border:1px solid var(--xns-divider); border-radius:50%; color:var(--xns-muted); background:var(--xns-toolbar-bg); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); display:flex; align-items:center; justify-content:center; cursor:pointer; box-shadow:var(--xns-float-shadow); opacity:.92; line-height:1; transition:transform .16s ease,opacity .2s ease,border-color .15s ease,color .15s ease,background-color .15s ease; pointer-events:auto; }
      .xns-scroll-btn:hover, .xns-scroll-btn:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-surface); opacity:1; transform:translateY(-1px) scale(1.04); outline:none; }
      .xns-scroll-btn[data-xns-tip]::after { position:absolute; right:calc(100% + 9px); top:50%; padding:5px 9px; border:1px solid var(--xns-divider); border-radius:7px; color:var(--xns-text); background:var(--xns-surface); box-shadow:var(--xns-float-shadow); content:attr(data-xns-tip); font:500 11.5px/1.2 var(--xns-font-sans); opacity:0; pointer-events:none; transform:translateY(-50%) translateX(5px); transition:opacity .15s ease,transform .15s ease; white-space:nowrap; }
      .xns-scroll-btn:hover::after, .xns-scroll-btn:focus-visible::after { opacity:1; transform:translateY(-50%) translateX(0); }
      .xns-scroll-btn svg { width:14px; height:14px; fill:none; stroke:currentColor; stroke-width:2.1; stroke-linecap:round; stroke-linejoin:round; }
      .xns-scroll-btn.hidden { opacity:0; pointer-events:none; }
      .xns-scroll-btn.xns-action-pending { opacity:.45; pointer-events:none; }
      .dark-layout .xns-modal { color:var(--xns-text); background:var(--xns-surface-muted); }
      .dark-layout .xns-modal-meta { color:var(--xns-muted); }
      .dark-layout .xns-modal-meta-label { color:var(--xns-subtle); }
      .dark-layout .xns-modal-header a, .dark-layout .xns-modal-close { background:var(--xns-surface); }
      .dark-layout .xns-modal-header .xns-modal-reply { color:var(--xns-accent); }
      .dark-layout .xns-modal-toolbar { color:var(--xns-muted); background:var(--xns-surface); }
      .dark-layout .xns-preview-composer-host { background:var(--xns-surface); }
      .dark-layout .xns-scroll-btn { border-color:var(--xns-divider); color:var(--xns-muted); background:rgba(39,39,39,.9); }
      .dark-layout .xns-scroll-btn:hover, .dark-layout .xns-scroll-btn:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-surface-muted); }
      .dark-layout .xns-scroll-btn[data-xns-tip]::after { color:var(--xns-text); background:var(--xns-surface); border-color:var(--xns-divider); }
      .dark-layout .xns-inline-retry { color:var(--xns-danger); background:var(--xns-surface); border-color:rgba(218,54,51,.4); }
      @media (prefers-reduced-motion:reduce) { .xns-overlay, .xns-modal { animation:none; } }
      @media (max-width:800px) { .xns-preview-scroll-btns { right:8px; } .xns-scroll-btn { width:32px !important; min-width:32px !important; max-width:32px !important; height:32px !important; min-height:32px !important; max-height:32px !important; flex-basis:32px; } }
      @media (max-width:640px) { .xns-overlay { padding:0; } .xns-modal { width:100%; height:100vh; max-height:100vh; border-radius:0; } .xns-modal-header { gap:8px; padding:11px 12px; } .xns-modal-actions { gap:4px; } .xns-modal-header a, .xns-modal-header .xns-modal-reply { padding:0 8px; } .xns-modal-toolbar { padding:6px 12px; } .xns-preview-composer-host { padding:0 12px; } .xns-modal-body { padding:10px 11px; } .xns-preview-scroll-btns { right:6px; } .xns-scroll-btn { width:30px !important; min-width:30px !important; max-width:30px !important; height:30px !important; min-height:30px !important; max-height:30px !important; flex-basis:30px; } .xns-lightbox { padding:10px; } .xns-lightbox-image { max-width:calc(100vw - 20px); max-height:calc(100vh - 20px); } .xns-toolbar-status { width:100%; max-width:none; margin-left:0; } }
`;
	var XNS_SETTINGS_STYLES = `
      .xns-settings-overlay { position:fixed; z-index:2147483600; inset:0; display:flex; align-items:center; justify-content:center; padding:20px; background:var(--xns-backdrop); backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); animation:xns-fade-in .14s ease-out; }
      .xns-settings-panel { box-sizing:border-box; width:min(480px,100%); max-height:calc(100vh - 40px); overflow:auto; padding:20px 22px; border:1px solid var(--xns-divider); border-radius:14px; color:var(--xns-text); background:var(--xns-surface); box-shadow:var(--xns-modal-shadow); font:13.5px/1.45 var(--xns-font-sans); animation:xns-modal-in .18s cubic-bezier(.16,1,.3,1); }
      .xns-settings-header { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px; padding-bottom:12px; border-bottom:1px solid var(--xns-divider); }
      .xns-settings-header h2 { margin:0; font-size:17px; font-weight:650; letter-spacing:-.015em; line-height:1.3; }
      .xns-settings-close { display:inline-flex; align-items:center; justify-content:center; width:30px; height:30px; padding:0; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-muted); background:var(--xns-surface-muted); cursor:pointer; font-size:18px; line-height:1; transition:border-color .15s ease,color .15s ease,background-color .15s ease; }
      .xns-settings-close:hover, .xns-settings-close:focus-visible { border-color:rgba(207,34,46,.3); color:var(--xns-danger); background:rgba(207,34,46,.08); outline:none; }
      .xns-settings-form { display:grid; gap:14px; }
      .xns-settings-field { display:grid; grid-template-columns:minmax(112px,1fr) minmax(160px,1.45fr); align-items:center; gap:5px 14px; }
      .xns-settings-label { color:var(--xns-text); font-size:13px; font-weight:600; }
      .xns-settings-field select { min-width:0; height:34px; padding:0 10px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:var(--xns-surface-muted); font:inherit; cursor:pointer; transition:border-color .15s ease,background-color .15s ease; }
      .xns-settings-field select:hover { border-color:var(--xns-card-hover-border); }
      .xns-settings-field select:focus-visible { border-color:var(--xns-text); outline:none; }
      .xns-settings-note { grid-column:2; color:var(--xns-muted); font-size:11.5px; line-height:1.35; }
      .xns-settings-actions { display:flex; justify-content:flex-end; gap:8px; margin-top:18px; padding-top:14px; border-top:1px solid var(--xns-divider); }
      .xns-settings-actions button { height:34px; padding:0 14px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:var(--xns-surface-muted); cursor:pointer; font:500 13px/1 var(--xns-font-sans); transition:border-color .15s ease,color .15s ease,background-color .15s ease,transform .1s ease; }
      .xns-settings-actions button:hover, .xns-settings-actions button:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-accent-tint); outline:none; }
      .xns-settings-actions button:active { transform:scale(.97); }
      .xns-settings-actions .xns-settings-primary { color:#fff; border-color:transparent; background:var(--xns-accent-strong); font-weight:600; }
      .xns-settings-actions .xns-settings-primary:hover, .xns-settings-actions .xns-settings-primary:focus-visible { color:#fff; border-color:transparent; background:var(--xns-accent); filter:brightness(1.06); }
      .xns-density-compact .xns-preview-thread > .content-item { padding-top:5px; padding-bottom:4px; }
      .xns-density-compact .xns-preview-thread .xns-comment-child { padding-top:4px !important; padding-bottom:3px !important; }
      .xns-density-compact .xns-post-toolbar { padding:5px 7px; }
      .dark-layout .xns-settings-overlay { background:var(--xns-backdrop); }
      .dark-layout .xns-settings-panel { background:var(--xns-surface); }
      @media (prefers-reduced-motion:reduce) { .xns-settings-overlay, .xns-settings-panel { animation:none; } }
      @media (max-width:640px) {
        .xns-settings-overlay { padding:12px; }
        .xns-settings-panel { max-height:calc(100vh - 24px); padding:16px; border-radius:12px; }
        .xns-settings-field { grid-template-columns:1fr; gap:4px; }
        .xns-settings-note { grid-column:1; }
      }
`;
	var XNS_STYLE_TOKENS = `
      :root {
        --xns-text: #333;
        --xns-muted: #64748b;
        --xns-subtle: #94a3b8;
        --xns-surface: #fff;
        --xns-surface-muted: #f8fafc;
        --xns-accent: #2ea44f;
        --xns-accent-strong: #2ea44f;
        --xns-accent-soft: rgba(0,0,0,.05);
        --xns-border: #e5e7eb;
        /* 卡片边框宽度：楼层关系线覆盖层要按它做左移补偿，改粗细只改这里。 */
        --xns-card-border: 2px;
        --xns-danger: #cf222e;
        --xns-warning: #9a6700;
        --xns-success: #1a7f37;
        /* 官方亮色 blockquote 竖线是 rgba(0,0,0,.1)，太淡；关系线需要能看清层级，明确略微加深。 */
        --xns-thread-line: rgba(0,0,0,.18);
        --xns-code-bg: #f1f5f9;
        --xns-code-border: #e2e8f0;
        --xns-code-text: #1e293b;
        --xns-accent-tint: rgba(46,164,79,.1);
        --xns-accent-tint-hover: rgba(46,164,79,.16);
        --xns-accent-border: rgba(46,164,79,.28);
        --xns-focus-ring: rgba(46,164,79,.22);
        --xns-divider: rgba(15,23,42,.08);
        --xns-card-hover-border: #cbd5e1;
        --xns-card-shadow: 0 1px 2px rgba(15,23,42,.04);
        --xns-card-hover-shadow: 0 4px 14px -2px rgba(15,23,42,.08);
        --xns-float-shadow: 0 10px 30px -6px rgba(15,23,42,.16), 0 2px 6px rgba(15,23,42,.06);
        --xns-modal-shadow: 0 24px 64px -12px rgba(15,23,42,.28), 0 0 0 1px rgba(15,23,42,.06);
        --xns-backdrop: rgba(15,23,42,.52);
        --xns-toolbar-bg: rgba(248,250,252,.9);
        --xns-scroll-thumb: rgba(100,116,139,.28);
        --xns-scroll-thumb-hover: rgba(100,116,139,.48);
        --xns-font-sans: Inter,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;
        --xns-font-mono: "JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
      }
      /* 暗色 token 取官方暗色主题的色值（官方定义在 body.dark-layout 上）：
         --body-text / --text-color / --disabled-text / --bg-main-color / --bg-sub-color /
         --sub-color / --main-color / --glass-color / --tabs-border 与暗色 markdown-alert 色。
         刻意不写 var(--…)：官方在亮色页面同样定义了这些变量，引用会把亮色值带进来。 */
      .dark-layout {
        --xns-text: #f1f1f1;
        --xns-muted: #aaa;
        --xns-subtle: #8a8a8a;
        --xns-surface: #272727;
        --xns-surface-muted: #3b3b3b;
        --xns-accent: #45ca6b;
        --xns-accent-strong: #2ea44f;
        --xns-accent-soft: rgba(255,255,255,.05);
        --xns-border: #2c2c2c;
        --xns-danger: #da3633;
        --xns-warning: #9e6a03;
        --xns-success: #238636;
        /* 同亮色：官方暗色 blockquote 竖线 rgba(255,255,255,.1) 偏淡，关系线略微加深。 */
        --xns-thread-line: rgba(255,255,255,.22);
        --xns-code-bg: #1e2024;
        --xns-code-border: rgba(255,255,255,.09);
        --xns-code-text: #e2e8f0;
        --xns-accent-tint: rgba(69,202,107,.14);
        --xns-accent-tint-hover: rgba(69,202,107,.22);
        --xns-accent-border: rgba(69,202,107,.35);
        --xns-focus-ring: rgba(69,202,107,.28);
        --xns-divider: rgba(255,255,255,.08);
        --xns-card-hover-border: rgba(255,255,255,.18);
        --xns-card-shadow: 0 1px 2px rgba(0,0,0,.2);
        --xns-card-hover-shadow: 0 6px 18px -2px rgba(0,0,0,.35);
        --xns-float-shadow: 0 12px 32px rgba(0,0,0,.45), 0 0 0 1px rgba(255,255,255,.08);
        --xns-modal-shadow: 0 28px 72px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.08);
        --xns-backdrop: rgba(0,0,0,.68);
        --xns-toolbar-bg: #3b3b3b;
        --xns-scroll-thumb: rgba(255,255,255,.18);
        --xns-scroll-thumb-hover: rgba(255,255,255,.32);
      }
`;
	function createStyleInstaller({ documentObj, styleId, ansiColors, ansiFgHex, ansiBgHex, ansiBrightHex, styleTokens, settingsStyles, previewShellStyles }) {
		function ansiRulesFor(prefix, property, hexes) {
			return ansiColors.map((name, index) => `.xns-preview-content .xns-ansi-${prefix}-${name} { ${property}:${hexes[index]}; }`).join(" ");
		}
		function installStyle() {
			if (documentObj.getElementById(styleId)) return;
			const style = documentObj.createElement("style");
			style.id = styleId;
			style.textContent = `
      ${styleTokens}
      ${settingsStyles}
      ${previewShellStyles}
      .xns-post-toolbar, .xns-post-toolbar * { box-sizing: border-box; }
      /* 右侧垂直居中停靠：右下角是站点自己的上下跳转按钮列（#fast-nav-button-group 固定在
         bottom:40px，三个按钮向上叠到约 160px），右上角是个人信息卡片，第三方插件也习惯往
         上下两个角堆控件。居中后两头都让开，只和右侧栏中段的卡片同高。 */
      .xns-post-toolbar { position:fixed; top:50%; right:14px; transform:translateY(-50%); z-index:1000; display:flex; align-items:center; flex-wrap:wrap; gap:7px; max-width:calc(100vw - 28px); margin:0; padding:6px 8px; border:1px solid var(--xns-divider); border-radius:12px; color:var(--xns-text); background:var(--xns-toolbar-bg); backdrop-filter:blur(12px) saturate(1.2); -webkit-backdrop-filter:blur(12px) saturate(1.2); font:12.5px/1.3 var(--xns-font-sans); box-shadow:var(--xns-float-shadow); transition:box-shadow .18s ease,border-color .18s ease; }
      .xns-post-toolbar button { padding:5px 10px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:transparent; cursor:pointer; font:500 12px/1.2 var(--xns-font-sans); transition:background-color .15s ease,border-color .15s ease,color .15s ease,box-shadow .15s ease,transform .1s ease; }
      .xns-post-toolbar button:hover, .xns-post-toolbar button:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-accent-tint); outline:none; }
      .xns-post-toolbar button:active { transform:scale(.97); }
      .xns-post-toolbar button[aria-pressed="true"] { color:var(--xns-accent-strong); border-color:var(--xns-accent-border); background:var(--xns-accent-tint); }
      .xns-post-mode-switch { display:inline-flex; gap:2px; padding:3px; border:1px solid var(--xns-divider); border-radius:9px; background:var(--xns-accent-soft); }
      .xns-post-mode-switch button { padding:4px 10px; border:0; border-radius:6px; color:var(--xns-muted); background:transparent; }
      .xns-post-mode-switch button:hover, .xns-post-mode-switch button:focus-visible { border-color:transparent; color:var(--xns-text); background:var(--xns-accent-soft); }
      .xns-post-mode-switch button[aria-pressed="true"] { border-color:transparent; color:var(--xns-accent-strong); background:var(--xns-surface); font-weight:600; box-shadow:0 1px 3px rgba(15,23,42,.12),0 0 0 .5px rgba(15,23,42,.05); }
      .xns-post-refresh:disabled { opacity:.55; cursor:default; }
      .xns-toolbar-status { display:inline-flex; align-items:center; gap:6px; max-width:min(62vw,720px); min-width:0; margin-left:auto; padding:0 4px; overflow:hidden; color:var(--xns-muted); font-size:12px; font-variant-numeric:tabular-nums; text-overflow:ellipsis; white-space:nowrap; }
      .xns-toolbar-status.is-loading::before { width:9px; height:9px; flex:0 0 9px; border:2px solid var(--xns-accent-border); border-top-color:var(--xns-accent); border-radius:50%; content:""; animation:xns-spin .85s linear infinite; }
      .xns-toolbar-status.is-failed { color:var(--xns-danger); }
      .xns-loading, .xns-status { margin:10px 0; padding:10px 14px; border:1px solid var(--xns-divider); border-radius:10px; color:var(--xns-muted); background:var(--xns-surface-muted); font:13px/1.45 var(--xns-font-sans); }
      .xns-comment-root[data-xns-floor], .xns-comment-child[data-xns-floor] { position:relative; }
      .xns-preview-thread .floor-link-wrapper, .xns-preview-content .floor-link-wrapper { position:absolute; top:9px; right:10px; }
      .xns-preview-thread .floor-link-wrapper .floor-link, .xns-preview-content .floor-link-wrapper .floor-link { display:inline-flex; align-items:center; padding:2px 7px; border-radius:999px; color:var(--xns-muted); background:var(--xns-accent-soft); font-size:12px; font-weight:500; font-variant-numeric:tabular-nums; line-height:18px; text-decoration:none; cursor:pointer; transition:color .14s ease,background-color .14s ease; }
      .xns-preview-thread .floor-link-wrapper .floor-link:hover, .xns-preview-thread .floor-link-wrapper .floor-link:focus-visible, .xns-preview-content .floor-link-wrapper .floor-link:hover, .xns-preview-content .floor-link-wrapper .floor-link:focus-visible { color:var(--xns-accent-strong); background:var(--xns-accent-tint); outline:none; }
      /* 楼中楼：每个子楼层都是一张和顶层楼层外观相同的卡片，
         整张卡片按层级右移 18px（margin-left = --xns-indent），层级一眼可见。
         关系线画在卡片左侧的空白里，由 ::before 覆盖层承载：覆盖层向左越出一整段缩进（再补回卡片边框宽度），
         于是它的左边缘与列表左边缘对齐，坐标仍与 JS（renderer.ts 的 applyThreadGeometry）一致：
         - 竖线逐层一条 3px 宽（x = 18k + 6，同官方 blockquote 竖线宽度），--xns-thread-columns 由 JS 按树结构生成：
           祖先里还有后续兄弟的层级贯穿整行（上下各溢出 3px 跨过 3px 条目间隙，同层竖线严丝合缝）；
         - 本层竖线不画在自己的卡片里（卡片不透底，画在本行会变成卡片内部的一条装饰线），它出现在子楼层的行上；
         - 9px 短横线从父层竖线右边缘（18(d-1) + 9）接到卡片左边缘，高度对准第一行（作者/时间）的垂直中心；
         - 本条是父层最后一条子楼层时，父层竖线不贯穿本行，只用 --xns-thread-stop-* 画到横线处（不空垂一条长线）；
         - content-visibility 必须回到 visible：外层卡片的 contain:paint 会把越出卡片左侧的竖线整体裁掉。 */
      .xns-preview-thread > .content-item.xns-comment-child { --xns-thread-elbow: 15px; position:relative; content-visibility:visible; margin:3px 0 0 var(--xns-indent, 0px); }
      .xns-preview-thread > .content-item.xns-comment-child::before { content:''; position:absolute; left:calc(-1 * var(--xns-indent, 0px) - var(--xns-card-border)); top:-3px; width:calc(100% + var(--xns-indent, 0px) + var(--xns-card-border)); height:calc(100% + 6px); pointer-events:none; background-image:var(--xns-thread-columns, none), linear-gradient(var(--xns-thread-line), var(--xns-thread-line)), linear-gradient(var(--xns-thread-line), var(--xns-thread-line)); background-repeat:no-repeat; background-size:100% 100%, 9px 3px, var(--xns-thread-stop-width, 0px) 21px; background-position:0 0, calc(var(--xns-indent, 0px) - 9px) var(--xns-thread-elbow), var(--xns-thread-stop-x, 0px) 0; }
      .xns-reply-list { margin:6px 0 0 !important; padding:0 !important; list-style:none !important; }
      .xns-floor-highlight { animation:xns-floor-highlight 1.8s ease both; }
      @keyframes xns-floor-highlight { 0%,100%{box-shadow:none} 20%{box-shadow:0 0 0 3px var(--xns-focus-ring),0 0 0 1px var(--xns-accent)} }
      .xns-preview-content { font-family:var(--xns-font-sans); font-size:14px; line-height:1.58; }
      .xns-preview-content pre { box-sizing:border-box; max-width:100%; overflow:auto; white-space:pre; }
      .xns-preview-content pre.xns-code-block { position:relative !important; margin:8px 0; padding:12px 68px 12px 14px; border:1px solid var(--xns-code-border); border-radius:9px; color:var(--xns-code-text); background:var(--xns-code-bg); font:12.5px/1.6 var(--xns-font-mono); }
      .xns-preview-content pre.xns-code-block code { font:inherit; background:transparent; }
      .xns-preview-content .xns-code-copy-btn { position:absolute; top:7px; right:8px; z-index:2; padding:3px 9px; border:1px solid var(--xns-divider); border-radius:6px; color:var(--xns-muted); background:var(--xns-surface); cursor:pointer; font:500 11.5px/1.25 var(--xns-font-sans); opacity:.92; transition:background-color .15s ease,color .15s ease,border-color .15s ease,opacity .15s ease; }
      .xns-preview-content .xns-code-copy-btn:hover, .xns-preview-content .xns-code-copy-btn:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent-strong); background:var(--xns-accent-tint); opacity:1; outline:none; }
      .xns-preview-content .xns-code-copy-btn.xns-copy-failed { border-color:transparent; color:#fff; background:var(--xns-danger); }
      ${ansiRulesFor("fg", "color", ansiFgHex)}
      ${ansiRulesFor("fg-bright", "color", ansiBrightHex)}
      ${ansiRulesFor("bg", "background", ansiBgHex)}
      ${ansiRulesFor("bg-bright", "background", ansiBrightHex)}
      .xns-preview-content .xns-ansi-bold { font-weight:700; } .xns-preview-content .xns-ansi-dim { opacity:.72; } .xns-preview-content .xns-ansi-italic { font-style:italic; } .xns-preview-content .xns-ansi-underline { text-decoration:underline; } .xns-preview-content .xns-ansi-strike { text-decoration:line-through; } .xns-preview-content .xns-ansi-hidden { visibility:hidden; } .xns-preview-content .xns-ansi-inverse { filter:invert(1); }
      .xns-preview-content .xns-markdown-tabs { margin:10px 0; overflow:hidden; border:1px solid var(--xns-divider); border-radius:10px; background:var(--xns-surface-muted); }
      .xns-preview-content .xns-markdown-tabs-nav { display:flex; align-items:center; flex-wrap:wrap; gap:4px; padding:6px 8px; border-bottom:1px solid var(--xns-divider); background:var(--xns-accent-soft); }
      .xns-preview-content .xns-markdown-tab { padding:5px 11px; border:1px solid transparent; border-radius:7px; color:var(--xns-muted); background:transparent; cursor:pointer; font:500 12.5px/1.25 var(--xns-font-sans); transition:color .14s ease,background-color .14s ease,box-shadow .14s ease; }
      .xns-preview-content .xns-markdown-tab:hover, .xns-preview-content .xns-markdown-tab:focus-visible { color:var(--xns-text); background:var(--xns-accent-soft); outline:none; }
      .xns-preview-content .xns-markdown-tab.is-active { border-color:var(--xns-divider); color:var(--xns-accent-strong); background:var(--xns-surface); font-weight:600; box-shadow:0 1px 3px rgba(15,23,42,.08); }
      .xns-preview-content .xns-markdown-tab-panel { display:none; padding:10px 12px; }
      .xns-preview-content .xns-markdown-tab-panel.is-active { display:block; }
      .xns-preview-content .nsk-magic-tabs { margin:10px 0; overflow:hidden; border:1px solid var(--xns-divider); border-radius:10px; background:var(--xns-surface-muted); }
      .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-title { display:inline-block; box-sizing:border-box; margin:0; padding:8px 14px; border:1px solid transparent; border-bottom:0; color:var(--xns-muted); background:transparent; cursor:pointer; font-size:13.5px; font-weight:500; line-height:1.3; vertical-align:bottom; transition:color .14s ease,background-color .14s ease; }
      .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-title:hover, .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-title:focus-visible { color:var(--xns-accent); outline:none; }
      .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-title.xns-active { border-color:var(--xns-divider); border-radius:8px 8px 0 0; color:var(--xns-accent-strong); background:var(--xns-surface); font-weight:600; }
      .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-body { display:none; clear:both; box-sizing:border-box; padding:10px 12px; border-top:1px solid var(--xns-divider); }
      .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-body.xns-active { display:block; }
      .xns-preview-content h1, .xns-preview-content h2, .xns-preview-content h3, .xns-preview-content p { line-height:1.58; }
      .xns-preview-content h1, .xns-preview-content h2, .xns-preview-content h3 { margin-top:0; }
      .xns-preview-content p { margin:4px 0 7px; }
      .xns-preview-post { margin:0 0 14px; padding:14px 16px; border:1px solid var(--xns-divider); border-radius:10px; background:var(--xns-surface-muted); box-shadow:var(--xns-card-shadow); }
      .xns-preview-post h1, .xns-preview-post h1.post-title, .xns-preview-post .post-title { margin:0 0 6px; font-size:19px; font-weight:650; letter-spacing:-.015em; line-height:1.35; }
      .xns-preview-post h2 { margin:6px 0 4px; font-size:16.5px; font-weight:600; }
      .xns-preview-post .nsk-content-meta-info { display:flex; align-items:center; flex-wrap:wrap; gap:4px 10px; margin:0 0 8px; color:var(--xns-muted); font-size:12px; line-height:1.3; }
      .xns-preview-post .post-content, .xns-preview-post article.post-content { margin:0; line-height:1.6; }
      .xns-preview-post .post-content p, .xns-preview-post article.post-content p { margin:3px 0 7px; }
      .xns-preview-post .post-content > :first-child, .xns-preview-post article.post-content > :first-child { margin-top:0; }
      .xns-preview-post .post-content > :last-child, .xns-preview-post article.post-content > :last-child { margin-bottom:0; }
      .xns-preview-comments { margin-top:14px; padding-top:12px; border-top:1px solid var(--xns-divider); }
      .xns-preview-comments > h3 { margin:0 0 10px; font-size:14.5px; font-weight:650; letter-spacing:-.01em; line-height:1.3; color:var(--xns-text); }
      .xns-preview-thread { margin:0; padding:0; list-style:none; }
      .xns-virtual-list > .xns-virtual-spacer { display:block !important; height:0; margin:0 !important; padding:0 !important; border:0 !important; list-style:none !important; pointer-events:none; }
      .xns-preview-thread > .content-item { margin:5px 0; padding:9px 12px 8px 10px; border:var(--xns-card-border) solid var(--xns-border); border-radius:7px; background:var(--xns-surface-muted); box-shadow:var(--xns-card-shadow); content-visibility:auto; contain-intrinsic-size:150px; transition:border-color .15s ease,box-shadow .15s ease; }
      .xns-preview-thread > .content-item:hover { border-color:var(--xns-card-hover-border); box-shadow:var(--xns-card-hover-shadow); }
      .xns-preview-thread .nsk-content-meta-info { display:flex; align-items:center; flex-wrap:wrap; gap:4px 8px; margin:0 0 4px; color:var(--xns-muted); font-size:12px; line-height:1.3; }
      .xns-preview-content .nsk-content-meta-info .content-info, .xns-preview-content .nsk-content-meta-info .date-created { display:inline-flex; align-items:center; flex-wrap:wrap; gap:5px; margin:0 !important; line-height:1.3; }
      .xns-preview-content .nsk-content-meta-info .date-created time { display:inline; white-space:nowrap; }
      .xns-preview-content .user-info-display { position:static !important; display:inline-flex !important; align-items:center; transform:none !important; margin:0 !important; padding:0 !important; }
      .xns-preview-thread .post-content, .xns-preview-thread article.post-content { margin:0; line-height:1.55; }
      .xns-preview-thread .post-content p, .xns-preview-thread article.post-content p { margin:3px 0 5px; }
      .xns-preview-thread .post-content > :first-child, .xns-preview-thread article.post-content > :first-child { margin-top:0; }
      .xns-preview-thread .post-content > :last-child, .xns-preview-thread article.post-content > :last-child { margin-bottom:0; }
      .xns-preview-thread .comment-menu, .xns-preview-menu { display:flex; align-items:center; flex-wrap:wrap; gap:3px 4px; margin-top:8px; padding-top:6px; border-top:1px solid var(--xns-divider); color:var(--xns-muted); font:12px/1.2 var(--xns-font-sans); }
      .xns-preview-thread .comment-menu > .menu-item, .xns-preview-menu > .menu-item { display:inline-flex; align-items:center; gap:4px; min-height:24px; padding:2px 7px; border:0; border-radius:6px; color:inherit; background:transparent; cursor:pointer; text-decoration:none; transition:color .14s ease,background-color .14s ease,transform .1s ease; }
      .xns-preview-thread .comment-menu > .menu-item:hover, .xns-preview-thread .comment-menu > .menu-item:focus-visible, .xns-preview-menu > .menu-item:hover, .xns-preview-menu > .menu-item:focus-visible { color:var(--xns-accent-strong); background:var(--xns-accent-tint); outline:none; }
      .xns-preview-thread .comment-menu > .menu-item:active, .xns-preview-menu > .menu-item:active { transform:scale(.96); }
      .xns-preview-thread .comment-menu > .menu-item[data-xns-action="quote"], .xns-preview-thread .comment-menu > .menu-item[data-xns-action="reply"], .xns-preview-menu > .menu-item[data-xns-action="quote"], .xns-preview-menu > .menu-item[data-xns-action="reply"] { margin-left:4px; }
      .xns-preview-thread .xns-action-icon, .xns-preview-menu .xns-action-icon { display:inline-flex; min-width:14px; justify-content:center; color:inherit; font-size:13.5px; line-height:1; }
      .xns-preview-thread .xns-action-count, .xns-preview-menu .xns-action-count { font-variant-numeric:tabular-nums; font-weight:500; }
      .xns-preview-thread .comment-menu > .menu-item.xns-action-pending, .xns-preview-menu > .menu-item.xns-action-pending { opacity:.55; pointer-events:none; }
      .xns-preview-thread .comment-menu > .menu-item.xns-action-failed, .xns-preview-menu > .menu-item.xns-action-failed { color:var(--xns-danger); background:rgba(207,34,46,.08); }
      /* 已操作状态：对齐官方 .comment-menu .menu-item.clicked 的红色高亮。 */
      .xns-preview-thread .comment-menu > .menu-item.xns-action-done, .xns-preview-menu > .menu-item.xns-action-done { color:#e70606; background:rgba(231,6,6,.08); }
      /* 预览菜单不提供“收藏”，但不真删官方那条（切回原版要用），只隐藏；复原时去掉标记。 */
      .xns-preview-thread .comment-menu > .menu-item[data-xns-menu-hidden], .xns-preview-menu > .menu-item[data-xns-menu-hidden] { display:none; }
      .xns-action-state { font-size:11px; }
      .xns-preview-composer { margin-top:10px; padding:12px; border:1px solid var(--xns-divider); border-radius:10px; background:var(--xns-surface); }
      .xns-preview-composer-title { margin:0 0 8px; font-size:13.5px; font-weight:600; color:var(--xns-text); }
      .xns-preview-composer textarea { display:block; box-sizing:border-box; width:100%; min-height:96px; resize:vertical; padding:9px 11px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:var(--xns-surface-muted); font:13.5px/1.55 var(--xns-font-sans); transition:border-color .15s ease,background-color .15s ease; }
      .xns-preview-composer textarea:focus { border-color:var(--xns-card-hover-border); background:var(--xns-surface); box-shadow:none; outline:none; }
      .xns-preview-composer-actions { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-top:10px; }
      .xns-preview-composer button, .xns-preview-composer a { display:inline-flex; align-items:center; justify-content:center; height:32px; padding:0 12px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:var(--xns-surface-muted); cursor:pointer; text-decoration:none; font:500 12.5px/1 var(--xns-font-sans); transition:border-color .15s ease,color .15s ease,background-color .15s ease,transform .1s ease; }
      .xns-preview-composer-actions > button:first-child { border-color:transparent; color:#fff; background:var(--xns-accent-strong); font-weight:600; }
      .xns-preview-composer-actions > button:first-child:hover, .xns-preview-composer-actions > button:first-child:focus-visible { border-color:transparent; color:#fff; background:var(--xns-accent); filter:brightness(1.06); outline:none; }
      .xns-preview-composer button:hover, .xns-preview-composer button:focus-visible, .xns-preview-composer a:hover, .xns-preview-composer a:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-accent-tint); outline:none; }
      .xns-preview-composer button:active, .xns-preview-composer a:active { transform:scale(.97); }
      .xns-preview-composer-status { color:var(--xns-muted); font-size:12px; }
      .xns-image-error { display:block; margin-top:5px; color:var(--xns-danger); font:12px/1.4 var(--xns-font-sans); }
      .xns-preview-content .vote-panel { margin:10px 0; padding:14px 16px; border:1px solid var(--xns-divider); border-radius:10px; background:var(--xns-surface); }
      .xns-preview-content .vote-panel fieldset { margin:0; padding:0; border:0; }
      .xns-preview-content .vote-panel .xns-vote-title { margin:0 0 10px; font-size:15px !important; font-weight:650; text-align:left !important; color:var(--xns-text); }
      .xns-preview-content .vote-panel .xns-vote-note { margin-top:8px; color:var(--xns-subtle); font-size:11.5px; }
      .xns-preview-content .vote-panel .pure-form { padding:2px 0; }
      .xns-preview-content .vote-panel form { background:var(--xns-surface-muted); border:1px solid var(--xns-divider); border-radius:9px; padding:10px 12px; }
      .xns-preview-content .vote-panel .vote-stat { display:flex; align-items:center; gap:8px; margin:3px 0; padding:6px 10px; border:1px solid var(--xns-divider); border-radius:8px; background:var(--xns-surface-muted); transition:background-color .14s ease,border-color .14s ease; }
      .xns-preview-content .vote-panel .vote-stat:hover { border-color:var(--xns-accent-border); background:var(--xns-accent-tint); }
      .xns-preview-content .vote-panel .pure-checkbox { display:flex; align-items:center; gap:9px; width:100%; cursor:pointer; }
      .xns-preview-content .vote-panel input[type="radio"], .xns-preview-content .vote-panel input[type="checkbox"] { margin:0; flex:0 0 auto; accent-color:var(--xns-accent-strong); }
      .xns-preview-content .vote-panel button { margin-top:10px; padding:6px 16px; border:0; border-radius:8px; color:#fff; background:var(--xns-accent-strong); cursor:pointer; font:600 13px/1.3 var(--xns-font-sans); transition:filter .15s ease,transform .1s ease; }
      .xns-preview-content .vote-panel button:hover:not(:disabled) { filter:brightness(1.06); }
      .xns-preview-content .vote-panel button:disabled { opacity:.55; cursor:not-allowed; }
      .xns-vote-status { margin-top:6px; color:var(--xns-muted); font-size:12px; }
      .xns-vote-status:empty { display:none; }
      .xns-vote-results { display:flex; flex-direction:column; gap:8px; margin:6px 0 8px; }
      .xns-vote-results .xns-vote-result { display:flex; flex-direction:column; gap:4px; }
      .xns-vote-results .xns-vote-result-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
      .xns-vote-results .xns-vote-result-head .vote-item-text { min-width:0; }
      .xns-vote-results .xns-vote-result-head .xns-vote-result-meta { flex:0 0 auto; font-variant-numeric:tabular-nums; }
      .xns-vote-results .vote-item-text { font-size:13px; line-height:1.35; }
      .xns-vote-results .xns-vote-bar-wrap { height:18px; border:1px solid var(--xns-divider); border-radius:999px; background:var(--xns-accent-soft); overflow:hidden; }
      .xns-vote-results .xns-vote-bar { box-sizing:border-box; min-width:30px; height:100%; padding:0 8px; display:flex; align-items:center; justify-content:flex-end; color:#fff; background:linear-gradient(90deg,var(--xns-accent-strong),var(--xns-accent)); font:600 11px/18px var(--xns-font-sans); font-variant-numeric:tabular-nums; border-radius:999px; transition:width .25s ease; }
      /* min-width 是为了让极小占比也能容下百分比文字；0 票不该因此长出一条绿杠。 */
      .xns-vote-results .xns-vote-bar-empty { min-width:0; padding:0; background:transparent; }
      .xns-vote-results .xns-vote-mine .vote-item-text { color:var(--xns-accent-strong); font-weight:600; }
      .xns-vote-results .xns-vote-result-meta { color:var(--xns-muted); font-size:12px; }
      .xns-vote-total { margin-top:4px; color:var(--xns-muted); font-size:12px; }
      .xns-preview-content img { cursor:zoom-in; }
      .xns-lightbox { position:fixed; z-index:2147483500; inset:0; display:flex; align-items:center; justify-content:center; padding:24px; background:rgba(8,10,14,.86); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); animation:xns-fade-in .15s ease-out; }
      .xns-lightbox-stage { position:relative; display:flex; align-items:center; justify-content:center; width:100%; height:100%; overflow:hidden; cursor:grab; }
      .xns-lightbox-stage.xns-dragging { cursor:grabbing; }
      .xns-lightbox-image { max-width:calc(100vw - 48px); max-height:calc(100vh - 48px); border-radius:8px; box-shadow:0 20px 60px rgba(0,0,0,.55); object-fit:contain; user-select:none; -webkit-user-drag:none; transform-origin:center; cursor:grab; }
      .xns-lightbox-stage.xns-dragging .xns-lightbox-image { cursor:grabbing; }
      .xns-lightbox-close, .xns-lightbox-open { position:absolute; z-index:1; display:inline-flex; align-items:center; justify-content:center; padding:7px 14px; border:1px solid rgba(255,255,255,.18); border-radius:999px; color:#fff; background:rgba(20,24,32,.72); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); cursor:pointer; text-decoration:none; font:500 13px/1.2 var(--xns-font-sans); transition:background-color .15s ease,border-color .15s ease,transform .12s ease; }
      .xns-lightbox-close { top:16px; right:16px; width:38px; height:38px; padding:0; font-size:21px; line-height:1; }
      .xns-lightbox-open { left:16px; bottom:16px; }
      .xns-lightbox-close:hover, .xns-lightbox-open:hover, .xns-lightbox-close:focus-visible, .xns-lightbox-open:focus-visible { border-color:rgba(255,255,255,.4); background:rgba(255,255,255,.18); outline:none; }
      .dark-layout .xns-preview-post, .dark-layout .xns-preview-thread > .content-item { color:var(--xns-text); background:var(--xns-surface); }
      .dark-layout .xns-preview-content a:not(.floor-link):not(.menu-item), .dark-layout .xns-preview-thread a:not(.floor-link):not(.menu-item) { color:#6cb6ff; }
      .dark-layout .xns-preview-content .vote-panel .vote-stat { background:var(--xns-surface); }
      .dark-layout .xns-preview-composer { background:var(--xns-surface-muted); }
      .dark-layout .xns-preview-composer-host > .xns-preview-composer { background:transparent; }
      .dark-layout .xns-preview-composer textarea { color:var(--xns-text); background:var(--xns-surface); }
      /* #2f2f2f = 官方暗色 --body-bg / --tab-active-bg（下面几处按下态沿用）。 */
      .dark-layout .xns-preview-content .xns-ansi-fg-black { color:var(--xns-code-text); } .dark-layout .xns-preview-content .xns-ansi-fg-white { color:#272727; }
      .dark-layout .xns-preview-content .xns-markdown-tabs { background:var(--xns-surface); } .dark-layout .xns-preview-content .xns-markdown-tabs-nav { background:var(--xns-surface-muted); } .dark-layout .xns-preview-content .xns-markdown-tab.is-active { color:var(--xns-accent); background:#2f2f2f; }
      .dark-layout .xns-preview-content .nsk-magic-tabs { background:var(--xns-surface); } .dark-layout .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-title.xns-active { color:var(--xns-accent); background:#2f2f2f; }
      .dark-layout .xns-post-toolbar { color:var(--xns-text); background:var(--xns-surface-muted); border-color:var(--xns-border); }
      .dark-layout .xns-post-toolbar button[aria-pressed="true"] { color:var(--xns-accent); border-color:var(--xns-accent-strong); background:#2f2f2f; }
      .dark-layout .xns-preview-content .vote-panel { background:var(--xns-surface-muted); }
      .dark-layout .xns-preview-content .vote-panel form { color:var(--xns-text); background:var(--xns-surface); border-color:var(--xns-border); }
      @media (max-width:640px) { .xns-preview-post { padding:10px 12px; } .xns-preview-post h1, .xns-preview-post h1.post-title, .xns-preview-post .post-title { font-size:17.5px; } .xns-lightbox { padding:10px; } .xns-lightbox-image { max-width:calc(100vw - 20px); max-height:calc(100vh - 20px); } .xns-toolbar-status { width:100%; max-width:none; margin-left:0; } }
    `;
			(documentObj.head || documentObj.documentElement || documentObj.body)?.appendChild(style);
		}
		return Object.freeze({
			ansiRulesFor,
			installStyle
		});
	}
	var xnsStyleInstaller = createStyleInstaller({
		documentObj: document,
		styleId: STYLE_ID,
		ansiColors: ANSI_COLORS,
		ansiFgHex: ANSI_FG_HEX,
		ansiBgHex: ANSI_BG_HEX,
		ansiBrightHex: ANSI_BRIGHT_HEX,
		styleTokens: XNS_STYLE_TOKENS,
		settingsStyles: XNS_SETTINGS_STYLES,
		previewShellStyles: XNS_PREVIEW_SHELL_STYLES
	});
	var installStyle = () => xnsStyleInstaller.installStyle();
	function createAppBootstrap({ documentObj, windowObj, pageInfo, state, installStyle, registerSettingsMenu, createPreviewEntryController, createFloorNavigationController, parseSameOriginUrl, getPostInfo, openPreviewModal, handleFloorClick, handlePreviewActionClick, handleVoteClick, handleKeydown, PostEnhancer }) {
		function start() {
			installStyle();
			registerSettingsMenu();
			const previewEntry = createPreviewEntryController({
				location: windowObj.location,
				parseSameOriginUrl,
				getPostInfo,
				openPreviewModal
			});
			const floorNavigation = createFloorNavigationController({
				enabled: Boolean(pageInfo),
				handleFloorClick
			});
			documentObj.addEventListener("click", handlePreviewActionClick, true);
			documentObj.addEventListener("click", handleVoteClick, true);
			documentObj.addEventListener("click", previewEntry.handle, true);
			documentObj.addEventListener("click", floorNavigation.handle, true);
			documentObj.addEventListener("keydown", handleKeydown, true);
			const ready = () => {
				if (!pageInfo || state.post) return;
				const enhancer = new PostEnhancer(pageInfo);
				state.post = enhancer;
				enhancer.init().catch(() => enhancer.restoreOriginal());
			};
			if (documentObj.readyState === "loading") documentObj.addEventListener("DOMContentLoaded", ready, { once: true });
			else ready();
		}
		return Object.freeze({ start });
	}
	createAppBootstrap({
		documentObj: document,
		windowObj: window,
		pageInfo,
		state,
		installStyle,
		registerSettingsMenu,
		createPreviewEntryController,
		createFloorNavigationController,
		parseSameOriginUrl,
		getPostInfo,
		openPreviewModal,
		handleFloorClick,
		handlePreviewActionClick,
		handleVoteClick,
		handleKeydown,
		PostEnhancer
	}).start();
})();
