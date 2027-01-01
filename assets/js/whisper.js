(function () {
  'use strict';

  // --- Configuration ---
  const BASE_API_URL = 'https://e5n.cc/api/v1/accounts/111136231674527355/statuses?exclude_replies=true&exclude_reblogs=true';
  const FIRST_PAGE_LIMIT = 15;
  const NEXT_PAGE_LIMIT = 12;
  const API_URL = `${BASE_API_URL}&limit=${FIRST_PAGE_LIMIT}`;
  const CACHE_KEY = 'mastodon_cache';
  const PENDING_KEY = 'mastodon_pending_update';
  const CACHE_LIFETIME = 7 * 24 * 60 * 60 * 1000;
  const UPDATE_INTERVAL = 60 * 1000;
  const MIN_FETCH_INTERVAL = 1800;
  const DAMPING_DELAY = 250;
  const REQUEST_TIMEOUT = 12000;
  const CACHE_TOUCH_INTERVAL = 60 * 60 * 1000;
  const UPDATE_CHECK_THROTTLE = 10000;
  const MAX_SCROLL_LOADS = 5;
  const DESKTOP_MEDIA = window.matchMedia('(min-width: 768px)');
  const PROFILE_URL = 'https://e5n.cc/@eallion';
  const FALLBACK_AVATAR = '/assets/images/mastodon/missing.png';

  // --- State ---
  let updateTimer = null;
  let visibilityBound = false;
  let currentMaxId = null;
  let isLoadingMore = false;
  let hasMore = true;
  let globalPostIndex = 0;
  let lastFetchTime = 0;
  let consecutiveErrorCount = 0;
  let scrollLoadCount = 0;
  let loadedPosts = [];
  let layoutDesktop = DESKTOP_MEDIA.matches;
  let columns = [];
  let feedRendered = false;
  let initialFetchInFlight = false;
  let blurhashDecode = null;
  let blurhashPromise = null;
  let firstPageRequest = null;
  let lastFirstPageCheckAt = 0;
  let feedGeneration = 0;
  const sanitizeCache = new Map();
  let relativeTimeTimer = null;
  let currentlyExpandedWrapper = null;
  let currentlyExpandedTextBody = null;
  let currentlyExpandedOverlay = null;
  let currentlyExpandedBtn = null;

  // --- Small helpers ---
  const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
  }

  function safeExternalUrl(value, fallback) {
    if (!value) return fallback || '';
    try {
      const url = new URL(value, window.location.origin);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (e) {}
    return fallback || '';
  }

  function replaceFileUrl(url) {
    return url ? String(url).replace('https://files.e5n.cc/', 'https://e5n-s3.content-delivery-network.cn/') : url;
  }

  function readStorageJson(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const value = JSON.parse(raw);
      return value && typeof value === 'object' ? value : null;
    } catch (e) {
      return null;
    }
  }

  function writeCache(cache) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch (e) {}
  }

  function removePending() {
    try {
      localStorage.removeItem(PENDING_KEY);
    } catch (e) {}
  }

  function readCache() {
    const cache = readStorageJson(CACHE_KEY);
    if (cache && Array.isArray(cache.data) && cache.data.length > 0) return cache;
    return null;
  }

  function readPending() {
    const pending = readStorageJson(PENDING_KEY);
    if (pending && Array.isArray(pending.data) && pending.data.length > 0) return pending;
    return null;
  }

  function readSeed() {
    const el = document.getElementById('mt-seed');
    if (!el) return null;
    try {
      const parsed = JSON.parse(el.textContent || '');
      if (Array.isArray(parsed)) return { statuses: parsed, generated_at: null };
      if (parsed && Array.isArray(parsed.statuses)) return parsed;
    } catch (e) {}
    return null;
  }

  // --- Relative time ---
  const relativeFormatter = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto', style: 'short' });
  const fullDateFormatter = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });

  function getRelativeTime(dateString) {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return '';
    const diff = Date.now() - date.getTime();
    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    const months = Math.floor(days / 30);
    const years = Math.floor(days / 365);
    if (years > 0) return relativeFormatter.format(-years, 'year').replace(/(\d+)([^\d]+)/, '$1 $2');
    if (months > 0) return relativeFormatter.format(-months, 'month').replace(/(\d+)([^\d]+)/, '$1 $2');
    if (days > 0) return relativeFormatter.format(-days, 'day').replace(/(\d+)([^\d]+)/, '$1 $2');
    if (hours > 0) return relativeFormatter.format(-hours, 'hour').replace(/(\d+)([^\d]+)/, '$1 $2');
    if (minutes > 0) return relativeFormatter.format(-minutes, 'minute').replace(/(\d+)([^\d]+)/, '$1 $2');
    return relativeFormatter.format(-seconds, 'second').replace(/(\d+)([^\d]+)/, '$1 $2');
  }

  function formatFullDate(dateString) {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return '';
    return fullDateFormatter.format(date);
  }

  function updateRelativeTimes() {
    document.querySelectorAll('time[data-created-at]').forEach((el) => {
      const iso = el.getAttribute('data-created-at');
      if (!iso) return;
      const text = getRelativeTime(iso);
      if (text) el.textContent = text;
    });
  }

  // --- Mastodon HTML sanitization + link rewriting ---
  const ALLOWED_TAGS = new Set([
    'A', 'P', 'BR', 'SPAN', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'INS',
    'CODE', 'PRE', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4',
    'H5', 'H6', 'HR', 'IMG', 'FIGURE', 'FIGCAPTION', 'TABLE', 'THEAD', 'TBODY',
    'TR', 'TD', 'TH', 'SMALL', 'SUB', 'SUP', 'MARK', 'ABBR', 'CITE', 'Q', 'DIV', 'TIME',
  ]);
  const DROP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'FORM',
    'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT',
  ]);
  const GLOBAL_ATTRS = new Set(['class', 'title', 'lang', 'dir']);
  const ATTR_ALLOW = {
    A: new Set(['href', 'rel', 'target', 'title', 'class', 'lang', 'dir']),
    IMG: new Set(['src', 'alt', 'title', 'class', 'width', 'height', 'loading', 'decoding']),
    TD: new Set(['colspan', 'rowspan', 'class', 'title']),
    TH: new Set(['colspan', 'rowspan', 'class', 'title']),
    OL: new Set(['start', 'class', 'title']),
    TIME: new Set(['datetime', 'class', 'title']),
  };
  const ALLOWED_HOSTS = ['e5n.cc', 'eallion.com', 'www.eallion.com'];

  function normalizeHref(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (raw.startsWith('#')) return raw;
    if (raw.toLowerCase().startsWith('mailto:')) return raw;
    try {
      const url = new URL(raw, 'https://e5n.cc');
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (e) {}
    return '';
  }

  function normalizeSrc(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
      const url = new URL(raw, 'https://e5n.cc');
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (e) {}
    return '';
  }

  function processAnchor(anchor) {
    const href = anchor.getAttribute('href');
    if (!href) return;
    if (href.startsWith('#')) return;
    if (href.toLowerCase().startsWith('mailto:')) {
      anchor.removeAttribute('target');
      anchor.setAttribute('rel', 'noopener noreferrer');
      return;
    }
    let url;
    try {
      url = new URL(href);
    } catch (e) {
      anchor.removeAttribute('href');
      return;
    }
    const host = url.hostname.toLowerCase();
    const isDirect = host === 'e5n.cc' || host === 's.e5n.cc';
    const isAllowed = ALLOWED_HOSTS.some((domain) => host === domain || host.endsWith('.' + domain));
    if (isDirect) {
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
    } else if (!isAllowed) {
      const encoded = btoa(encodeURIComponent(url.href));
      anchor.setAttribute('href', `https://www.eallion.com/go/?target=${encodeURIComponent(encoded)}`);
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
    }
  }

  function sanitizeNode(node) {
    Array.from(node.childNodes).forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) return;
      if (child.nodeType !== Node.ELEMENT_NODE) {
        child.remove();
        return;
      }
      const tag = child.tagName.toUpperCase();
      if (DROP_TAGS.has(tag)) {
        child.remove();
        return;
      }
      if (!ALLOWED_TAGS.has(tag)) {
        sanitizeNode(child);
        const fragment = document.createDocumentFragment();
        while (child.firstChild) fragment.appendChild(child.firstChild);
        child.replaceWith(fragment);
        return;
      }
      const allowedAttrs = ATTR_ALLOW[tag] || GLOBAL_ATTRS;
      Array.from(child.attributes).forEach((attr) => {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || !allowedAttrs.has(name)) {
          child.removeAttribute(attr.name);
          return;
        }
        if (name === 'href') {
          const href = normalizeHref(attr.value);
          if (href) child.setAttribute('href', href);
          else child.removeAttribute('href');
        } else if (name === 'src') {
          const src = normalizeSrc(attr.value);
          if (src) child.setAttribute('src', src);
          else child.removeAttribute('src');
        }
      });
      if (tag === 'A') processAnchor(child);
      if (tag === 'IMG') {
        child.setAttribute('loading', 'lazy');
        child.setAttribute('decoding', 'async');
      }
      sanitizeNode(child);
    });
  }

  function sanitizeRichHtml(html, options) {
    if (!html) return '';
    const opts = options || {};
    const cacheKey = (opts.removeQuoteInline ? 'q|' : '|') + html;
    const cached = sanitizeCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const doc = new DOMParser().parseFromString(`<div id="whisper-root">${html}</div>`, 'text/html');
    const root = doc.getElementById('whisper-root');
    if (!root) return '';
    if (opts.removeQuoteInline) {
      root.querySelectorAll('.quote-inline').forEach((el) => el.remove());
    }
    sanitizeNode(root);
    const output = root.innerHTML
      .replace(/:star_solid:/g, '🌕')
      .replace(/:star_half:/g, '<span style="transform: scaleX(-1); display: inline-block;">🌓</span>')
      .replace(/:star_empty:/g, '🌑');
    if (sanitizeCache.size >= 100) {
      sanitizeCache.delete(sanitizeCache.keys().next().value);
    }
    sanitizeCache.set(cacheKey, output);
    return output;
  }

  // --- Rendering ---
  function renderMediaHtml(mediaItems, isSensitive) {
    if (!Array.isArray(mediaItems) || mediaItems.length === 0) return '';
    const media = mediaItems.filter((item) => item && (item.url || item.preview_url));
    if (media.length === 0) return '';
    const single = media.length === 1;
    const itemsHtml = media.map((item) => {
      const rawUrl = safeExternalUrl(item.url || item.preview_url, '');
      const fullUrl = safeExternalUrl(replaceFileUrl(item.url || item.preview_url), rawUrl);
      if (!fullUrl) return '';
      const isImage = !item.type || item.type === 'image';
      const alt = item.description || (isImage ? '图片附件' : '视频附件');
      const itemClass = `whisper-media-item${isImage ? ' js-whisper-lightbox' : ''}`;
      const zoomHtml = `<span class="whisper-media-zoom" aria-hidden="true"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg></span>`;
      const metaHtml = single
        ? `<span class="whisper-media-meta">
            <span class="whisper-media-title">${isImage ? '图片' : '视频附件'}</span>
            <span class="whisper-media-hint">${isImage ? '点击查看原图' : '点击打开附件'}</span>
          </span>
          <span class="whisper-media-arrow" aria-hidden="true"><svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg></span>`
        : '';
      return `<a class="${itemClass}" href="${esc(fullUrl)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(alt)}">
        <span class="whisper-media-thumb">
          <canvas class="whisper-blurhash" data-blurhash="${esc(item.blurhash || '')}" aria-hidden="true"></canvas>
          ${isImage && !single ? zoomHtml : ''}
        </span>
        ${metaHtml}
      </a>`;
    }).join('');
    if (!itemsHtml) return '';
    return `<div class="whisper-media${single ? ' whisper-media--single' : ''}${isSensitive ? ' is-sensitive' : ''}" view-image>
      ${itemsHtml}
      ${isSensitive ? '<button type="button" class="whisper-media-reveal" data-reveal-media>显示敏感内容</button>' : ''}
    </div>`;
  }

  function renderQuoteHtml(quoteSource) {
    if (!quoteSource || !quoteSource.quoted_status) return '';
    const quoted = quoteSource.quoted_status;
    const quoteUrl = safeExternalUrl(quoted.url, PROFILE_URL);
    const quotedContent = sanitizeRichHtml(quoted.content || '');
    const quotedMedia = renderMediaHtml(quoted.media_attachments, !!quoted.sensitive);
    const avatar = safeExternalUrl(replaceFileUrl(quoted.account && quoted.account.avatar), FALLBACK_AVATAR);
    const displayName = (quoted.account && quoted.account.display_name) || '';
    const acct = quoted.account && quoted.account.acct ? '@' + quoted.account.acct : '';
    return `<div class="whisper-quote">
      <a class="whisper-quote-head" href="${esc(quoteUrl)}" target="_blank" rel="noopener noreferrer">
        <img class="whisper-quote-avatar" src="${esc(avatar)}" alt="" loading="lazy" decoding="async">
        <span class="whisper-quote-name">${esc(displayName)}</span>
        <span class="whisper-quote-handle">${esc(acct)}</span>
      </a>
      <div class="whisper-quote-content whisper-rich">${quotedContent}</div>
      ${quotedMedia}
    </div>`;
  }

  function createPostElement(post) {
    const article = document.createElement('article');
    article.className = 'whisper-card';
    article.dataset.postId = post.id || '';

    const source = post.reblog || post;
    const isReblog = !!post.reblog;
    const account = source.account || {};
    const avatarSrc = isReblog
      ? safeExternalUrl(replaceFileUrl(account.avatar), FALLBACK_AVATAR)
      : '/eallion.webp';
    const displayName = isReblog ? (account.display_name || '') : 'Charles Chin';
    const acctHandle = isReblog ? (account.acct ? '@' + account.acct : '') : '@eallion@e5n.cc';
    const postUrl = safeExternalUrl(post.url, PROFILE_URL);
    const createdIso = post.created_at || '';
    const relativeTime = getRelativeTime(createdIso);
    const fullDate = formatFullDate(createdIso);

    const quoteSource = post.quote && post.quote.quoted_status
      ? post.quote
      : (post.reblog && post.reblog.quote && post.reblog.quote.quoted_status ? post.reblog.quote : null);
    const mainContent = sanitizeRichHtml(source.content || '', { removeQuoteInline: !!quoteSource });
    const quoteHtml = renderQuoteHtml(quoteSource);
    const mediaList = source.media_attachments || [];
    const mediaHtml = renderMediaHtml(mediaList, !!(source.sensitive || post.sensitive));

    const repostHtml = isReblog
      ? `<div class="whisper-repost">
          <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>
          <span>${esc(displayName)} 转发了</span>
        </div>`
      : '';

    article.innerHTML = `
      ${repostHtml}
      <div class="whisper-post-head">
        <a href="${esc(PROFILE_URL)}" target="_blank" rel="noopener noreferrer" class="whisper-author">
          <img class="whisper-avatar" src="${esc(avatarSrc)}" alt="" loading="lazy" decoding="async">
          <span class="whisper-author-name">${esc(displayName)}</span>
          <span class="whisper-author-handle">${esc(acctHandle)}</span>
        </a>
        <div class="whisper-post-time">
          <a href="${esc(postUrl)}" target="_blank" rel="noopener noreferrer"><time datetime="${esc(createdIso)}" data-created-at="${esc(createdIso)}" title="${esc(fullDate)}">${esc(relativeTime)}</time></a>
        </div>
      </div>
      <div class="whisper-content whisper-rich">
        <div class="whisper-text-wrapper">
          <div class="whisper-text-body">
            ${mainContent}
            ${quoteHtml}
          </div>
        </div>
      </div>
      ${mediaHtml}
      <footer class="whisper-post-footer">
        <a class="whisper-open-link" href="${esc(postUrl)}" target="_blank" rel="noopener noreferrer">
          <span>在 Mastodon 查看</span>
          <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
        </a>
      </footer>`;
    return article;
  }

  function buildLayout() {
    const wrapper = document.getElementById('mt-posts-wrapper');
    if (!wrapper) return;
    wrapper.innerHTML = '';
    columns = [];
    if (layoutDesktop) {
      const container = document.createElement('div');
      container.className = 'whisper-columns';
      for (let i = 0; i < 3; i++) {
        const col = document.createElement('div');
        col.className = 'whisper-col';
        container.appendChild(col);
        columns.push(col);
      }
      wrapper.appendChild(container);
    } else {
      const list = document.createElement('div');
      list.className = 'whisper-list';
      wrapper.appendChild(list);
      columns = [list];
    }
  }

  function appendPostElements(articles) {
    if (!articles.length || !columns[0]) return;
    if (!layoutDesktop || columns.length !== 3) {
      const fragment = document.createDocumentFragment();
      articles.forEach((article) => fragment.appendChild(article));
      columns[0].appendChild(fragment);
      return;
    }

    const gap = parseFloat(window.getComputedStyle(columns[0]).rowGap) || 0;
    const hasChildren = columns.map((col) => col.children.length > 0);
    const runningHeights = columns.map((col) => col.offsetHeight);
    const measuredIn = columns[0];

    // Measure every new card in one layout pass, then distribute without further reads.
    const measureFragment = document.createDocumentFragment();
    articles.forEach((article) => measureFragment.appendChild(article));
    measuredIn.appendChild(measureFragment);
    const heights = articles.map((article) => article.getBoundingClientRect().height);

    articles.forEach((article, i) => {
      const minHeight = Math.min(...runningHeights);
      const maxHeight = Math.max(...runningHeights);
      const orderIndex = Number(article.style.order);
      const defaultIndex = (Number.isFinite(orderIndex) ? orderIndex : globalPostIndex + i) % 3;
      const targetIndex = maxHeight - minHeight >= 210
        ? runningHeights.indexOf(minHeight)
        : defaultIndex;
      columns[targetIndex].appendChild(article);
      runningHeights[targetIndex] += heights[i] + (hasChildren[targetIndex] ? gap : 0);
      hasChildren[targetIndex] = true;
    });
  }

  function initViewImage() {
    if (!window.ViewImage || typeof window.ViewImage.init !== 'function') {
      window.setTimeout(initViewImage, 150);
      return;
    }
    try {
      window.ViewImage.init('.js-whisper-lightbox');
    } catch (e) {}
  }

  function finalizeRender() {
    renderBlurhashCanvases();
    updateRelativeTimes();
    checkAndSetupExpandButtons();
    initViewImage();
  }

  function renderFeed(data, options) {
    const opts = options || {};
    const append = !!opts.append;
    let list = Array.isArray(data) ? data : [];
    const wrapper = document.getElementById('mt-posts-wrapper');
    if (!wrapper) return;

    if (!append) {
      feedGeneration++;
      loadedPosts = list.slice();
      globalPostIndex = 0;
      buildLayout();
    } else {
      const knownIds = new Set(loadedPosts.map((post) => post && post.id));
      const fresh = list.filter((post) => post && post.id && !knownIds.has(post.id));
      loadedPosts = loadedPosts.concat(fresh);
      list = fresh;
    }

    const articles = [];
    list.forEach((post) => {
      if (!post) return;
      const article = createPostElement(post);
      article.style.order = globalPostIndex++;
      articles.push(article);
    });
    appendPostElements(articles);

    if (loadedPosts.length > 0) {
      currentMaxId = loadedPosts[loadedPosts.length - 1].id || null;
    }
    feedRendered = loadedPosts.length > 0;
    wrapper.setAttribute('aria-busy', 'false');
    wrapper.classList.remove('is-error');
    finalizeRender();
  }

  // --- Expand/collapse ---
  function expandPost(wrapperEl, textBodyEl, overlayEl, btnEl) {
    if (currentlyExpandedTextBody && currentlyExpandedTextBody !== textBodyEl) {
      collapsePost(currentlyExpandedWrapper, currentlyExpandedTextBody, currentlyExpandedOverlay, currentlyExpandedBtn);
    }
    textBodyEl.classList.remove('whisper-text-clamp');
    if (overlayEl) overlayEl.className = 'whisper-expand-overlay whisper-expand-overlay--expanded';
    if (btnEl) {
      btnEl.setAttribute('aria-expanded', 'true');
      btnEl.innerHTML = '<span>收起正文</span><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="inline-block size-3" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>';
    }
    currentlyExpandedWrapper = wrapperEl;
    currentlyExpandedTextBody = textBodyEl;
    currentlyExpandedOverlay = overlayEl;
    currentlyExpandedBtn = btnEl;
  }

  function collapsePost(wrapperEl, textBodyEl, overlayEl, btnEl) {
    if (!textBodyEl) return;
    textBodyEl.classList.add('whisper-text-clamp');
    if (overlayEl) overlayEl.className = 'whisper-expand-overlay';
    if (btnEl) {
      btnEl.setAttribute('aria-expanded', 'false');
      btnEl.innerHTML = '<span>显示全文</span><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="inline-block size-3" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    }
    if (currentlyExpandedTextBody === textBodyEl) {
      currentlyExpandedWrapper = null;
      currentlyExpandedTextBody = null;
      currentlyExpandedOverlay = null;
      currentlyExpandedBtn = null;
    }
  }

  function checkAndSetupExpandButtons() {
    const wrappers = Array.from(document.querySelectorAll('#mt-posts-wrapper .whisper-text-wrapper'))
      .filter((wrapperEl) => !wrapperEl.dataset.expandSetup);
    const entries = [];
    wrappers.forEach((wrapperEl) => {
      const textBodyEl = wrapperEl.querySelector('.whisper-text-body');
      if (!textBodyEl) return;
      textBodyEl.classList.add('whisper-text-clamp');
      entries.push({ wrapperEl, textBodyEl });
    });

    // Read all heights after all clamp classes are written to avoid layout thrashing.
    const needsExpand = entries.map(({ textBodyEl }) => textBodyEl.scrollHeight > textBodyEl.clientHeight + 4);

    entries.forEach(({ wrapperEl, textBodyEl }, i) => {
      if (needsExpand[i]) {
        wrapperEl.dataset.expandSetup = 'true';
        const overlayEl = document.createElement('div');
        overlayEl.className = 'whisper-expand-overlay';
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'whisper-expand-btn';
        toggleBtn.setAttribute('aria-expanded', 'false');
        toggleBtn.innerHTML = '<span>显示全文</span><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="inline-block size-3" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
        overlayEl.appendChild(toggleBtn);
        wrapperEl.appendChild(overlayEl);
      } else {
        textBodyEl.classList.remove('whisper-text-clamp');
      }
    });
  }

  // Collapse expanded posts once they scroll fully out of view.
  window.addEventListener('scroll', () => {
    if (!currentlyExpandedWrapper) return;
    const article = currentlyExpandedWrapper.closest('article');
    if (!article) return;
    const rect = article.getBoundingClientRect();
    const viewportH = window.innerHeight || document.documentElement.clientHeight;
    if (rect.bottom < 0 || rect.top > viewportH) {
      collapsePost(currentlyExpandedWrapper, currentlyExpandedTextBody, currentlyExpandedOverlay, currentlyExpandedBtn);
    }
  }, { passive: true });

  // --- Event delegation for generated UI ---
  function bindFeedEvents() {
    const wrapper = document.getElementById('mt-posts-wrapper');
    if (!wrapper) return;

    wrapper.addEventListener('click', (event) => {
      const expandBtn = event.target.closest('.whisper-expand-btn');
      if (expandBtn) {
        const wrapperEl = expandBtn.closest('.whisper-text-wrapper');
        if (!wrapperEl) return;
        const textBodyEl = wrapperEl.querySelector('.whisper-text-body');
        const overlayEl = wrapperEl.querySelector('.whisper-expand-overlay');
        if (!textBodyEl || !overlayEl) return;
        if (textBodyEl.classList.contains('whisper-text-clamp')) {
          expandPost(wrapperEl, textBodyEl, overlayEl, expandBtn);
        } else {
          collapsePost(wrapperEl, textBodyEl, overlayEl, expandBtn);
        }
        return;
      }

      const revealBtn = event.target.closest('[data-reveal-media]');
      if (revealBtn) {
        const media = revealBtn.closest('.whisper-media');
        if (media) media.classList.add('is-revealed');
      }
    });

    // Delegate image error handling (no inline handlers in generated markup).
    wrapper.addEventListener('error', (event) => {
      const target = event.target;
      if (!target || !target.classList) return;
      if (target.classList.contains('whisper-avatar') || target.classList.contains('whisper-quote-avatar')) {
        if (target.getAttribute('src') !== FALLBACK_AVATAR) {
          target.setAttribute('src', FALLBACK_AVATAR);
        }
      }
    }, true);
  }

  // --- Blurhash ---
  function ensureBlurhash() {
    if (blurhashDecode || blurhashPromise) return;
    const page = document.querySelector('.whisper-page');
    const src = page && page.dataset.blurhashSrc;
    if (!src) return;
    blurhashPromise = import(src)
      .then((mod) => {
        blurhashDecode = mod.decodeBlurHash;
        renderBlurhashCanvases();
      })
      .catch(() => {});
  }

  function renderBlurhashCanvases() {
    const canvases = document.querySelectorAll('canvas[data-blurhash]');
    if (!canvases.length) return;
    if (!blurhashDecode) {
      ensureBlurhash();
      return;
    }
    canvases.forEach((canvas) => {
      if (canvas.dataset.decoded) return;
      const hash = canvas.getAttribute('data-blurhash');
      if (!hash) {
        canvas.hidden = true;
        canvas.dataset.decoded = '1';
        return;
      }
      try {
        // Every thumbnail is a 64px square; no layout read is needed.
        const decodeSize = 64;
        const pixels = blurhashDecode(hash, decodeSize, decodeSize);
        canvas.width = decodeSize;
        canvas.height = decodeSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.putImageData(new ImageData(pixels, decodeSize, decodeSize), 0, 0);
        canvas.dataset.decoded = '1';
      } catch (e) {
        canvas.hidden = true;
        canvas.dataset.decoded = '1';
      }
    });
  }

  // --- Loading / error UI ---
  function hideInitialLoading() {
    const wrapper = document.getElementById('mt-posts-wrapper');
    if (!wrapper) return;
    const skeleton = wrapper.querySelector('.whisper-skeleton');
    if (skeleton) skeleton.remove();
  }

  function renderError(isTimeout) {
    const wrapper = document.getElementById('mt-posts-wrapper');
    if (!wrapper) return;
    wrapper.setAttribute('aria-busy', 'false');
    wrapper.classList.add('is-error');
    wrapper.innerHTML = `<div class="whisper-error" role="status">
      <span>${isTimeout ? '加载超时，请稍后重试。' : '暂时无法加载说说，请稍后重试。'}</span>
      <button type="button" class="whisper-retry-btn" data-retry-fetch>重新加载</button>
    </div>`;
  }

  // --- Update prompt ---
  function hideUpdateButton() {
    const placeholder = document.getElementById('mt-update-button-placeholder');
    if (!placeholder) return;
    placeholder.innerHTML = '';
    placeholder.hidden = true;
  }

  function showUpdateButton(newCount) {
    const placeholder = document.getElementById('mt-update-button-placeholder');
    if (!placeholder) return;
    const countText = newCount > 0 ? `${newCount} 条新嘟文` : '嘟文已更新';
    if (!placeholder.hidden) {
      const label = placeholder.querySelector('.whisper-update-btn span:last-child');
      if (label) label.textContent = `查看 ${countText}`;
      return;
    }
    placeholder.innerHTML = `<button type="button" class="whisper-update-btn" data-load-new>
      <span class="whisper-spinner" aria-hidden="true"></span>
      <span>查看 ${esc(countText)}</span>
    </button>`;
    placeholder.hidden = false;
  }

  function loadNewContent() {
    const pending = readPending();
    const cache = readCache();
    if (pending) {
      renderFeed(pending.data);
      writeCache(pending);
      removePending();
      hideUpdateButton();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setupInfiniteScroll();
      window.setTimeout(() => autoLoadIfSentinelVisible(true), 0);
    } else if (cache) {
      renderFeed(cache.data);
      hideUpdateButton();
    } else {
      hideUpdateButton();
    }
  }

  // --- API ---
  function fetchWithTimeout(url, options) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    return fetch(url, Object.assign({}, options, { signal: controller.signal }))
      .finally(() => window.clearTimeout(timer));
  }

  function fetchFirstPage(isForegroundCheck) {
    if (firstPageRequest) return firstPageRequest;
    lastFirstPageCheckAt = Date.now();
    firstPageRequest = fetchFirstPageInner(isForegroundCheck).finally(() => {
      firstPageRequest = null;
    });
    return firstPageRequest;
  }

  async function fetchFirstPageInner(isForegroundCheck) {
    const cached = readCache();
    const pending = readPending();
    const etagSource = pending || cached;
    const etag = etagSource && etagSource.etag ? etagSource.etag : null;
    const headers = etag ? { 'If-None-Match': etag } : {};

    try {
      const response = await fetchWithTimeout(API_URL, { headers });
      if (response.status === 304) {
        if (cached && Date.now() - (cached.timestamp || 0) > CACHE_TOUCH_INTERVAL) {
          writeCache(Object.assign({}, cached, { timestamp: Date.now() }));
        }
        if (pending) {
          // Server still matches the pending snapshot; keep it until the user clicks the prompt.
          return { status: 'pending', data: null, etag: etag };
        }
        hideUpdateButton();
        return { status: 'unchanged', data: null, etag: etag };
      }
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error('unexpected response');
      const newEtag = response.headers.get('ETag') || String(Date.now());
      const newCacheItem = { data: data, timestamp: Date.now(), etag: newEtag };

      if (isForegroundCheck && feedRendered && loadedPosts.length > 0) {
        const firstId = data[0] && data[0].id;
        const currentFirstId = loadedPosts[0] && loadedPosts[0].id;
        if (firstId && firstId !== currentFirstId) {
          try {
            localStorage.setItem(PENDING_KEY, JSON.stringify(newCacheItem));
          } catch (e) {}
          const knownIds = new Set(loadedPosts.map((post) => post.id));
          const newCount = data.filter((post) => post && !knownIds.has(post.id)).length;
          showUpdateButton(newCount);
          return { status: 'pending', data: null, etag: newEtag };
        }
        writeCache(newCacheItem);
        if (pending) removePending();
        hideUpdateButton();
        return { status: 'unchanged', data: null, etag: newEtag };
      }

      writeCache(newCacheItem);
      if (pending) removePending();
      return { status: 'updated', data: data, etag: newEtag };
    } catch (error) {
      if (!isForegroundCheck) {
        return { status: 'error', data: null, etag: etag, error: error };
      }
      return { status: 'error', data: null, etag: etag, error: error };
    }
  }

  async function initialFetch() {
    if (initialFetchInFlight) return;
    initialFetchInFlight = true;
    const result = await fetchFirstPage(false);
    initialFetchInFlight = false;
    if (result.status === 'updated' && result.data) {
      renderFeed(result.data);
      setupInfiniteScroll();
      startUpdateChecks();
      autoLoadIfSentinelVisible(true);
    } else if (result.status === 'unchanged') {
      // Content matched cached ETag; if somehow nothing is rendered, pull cache.
      const cached = readCache();
      if (cached) {
        renderFeed(cached.data);
        setupInfiniteScroll();
        startUpdateChecks();
      } else {
        renderError(false);
      }
    } else {
      const isTimeout = !!(result && result.error && result.error.name === 'AbortError');
      renderError(isTimeout);
    }
  }

  async function fetchNextPage(isManual, opts) {
    const options = opts || {};
    const now = Date.now();
    const bypassCooldown = !!options.bypassCooldown;
    if (!isManual && !bypassCooldown && now - lastFetchTime < MIN_FETCH_INTERVAL) return;
    if (!isManual && scrollLoadCount >= MAX_SCROLL_LOADS) {
      showLoadMoreButton();
      return;
    }
    if (isLoadingMore || !hasMore || !currentMaxId) return;
    if (consecutiveErrorCount >= 3) {
      window.setTimeout(() => { consecutiveErrorCount = 0; }, 10000);
      return;
    }

    isLoadingMore = true;
    lastFetchTime = now;
    const generation = feedGeneration;
    let success = false;
    const spinner = document.getElementById('mt-infinite-spinner');
    const noMoreEl = document.getElementById('mt-no-more');
    if (spinner) spinner.hidden = false;

    try {
      const fetchUrl = `${BASE_API_URL}&limit=${NEXT_PAGE_LIMIT}&max_id=${encodeURIComponent(currentMaxId)}`;
      const [response] = await Promise.all([
        fetchWithTimeout(fetchUrl),
        new Promise((resolve) => window.setTimeout(resolve, DAMPING_DELAY)),
      ]);
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const newPosts = await response.json();
      if (!Array.isArray(newPosts)) throw new Error('unexpected response');
      if (generation !== feedGeneration) return;
      consecutiveErrorCount = 0;
      if (newPosts.length === 0) {
        hasMore = false;
        if (noMoreEl) noMoreEl.hidden = false;
        return;
      }
      renderFeed(newPosts, { append: true });
      success = true;
      if (newPosts.length < NEXT_PAGE_LIMIT) {
        hasMore = false;
        if (noMoreEl) noMoreEl.hidden = false;
      }
    } catch (error) {
      consecutiveErrorCount++;
      console.warn('加载下一页 statuses 失败:', error);
    } finally {
      isLoadingMore = false;
      if (spinner) spinner.hidden = true;
      if (!isManual && success) scrollLoadCount++;
      if (isManual || scrollLoadCount >= MAX_SCROLL_LOADS) showLoadMoreButton();
      if (!isManual && success && scrollLoadCount < MAX_SCROLL_LOADS) {
        window.setTimeout(() => autoLoadIfSentinelVisible(false), MIN_FETCH_INTERVAL);
      }
    }
  }

  function showLoadMoreButton() {
    const btn = document.getElementById('mt-load-more-button');
    if (!btn) return;
    btn.hidden = !(hasMore && !isLoadingMore);
  }

  function autoLoadIfSentinelVisible(bypassCooldown) {
    if (!hasMore || isLoadingMore || !currentMaxId) return;
    if (scrollLoadCount >= MAX_SCROLL_LOADS) {
      showLoadMoreButton();
      return;
    }
    const sentinel = document.getElementById('mt-sentinel');
    if (!sentinel) return;
    const rect = sentinel.getBoundingClientRect();
    const viewportH = window.innerHeight || document.documentElement.clientHeight;
    if (rect.top <= viewportH + 100) {
      fetchNextPage(false, { bypassCooldown: !!bypassCooldown });
    }
  }

  function setupInfiniteScroll() {
    const sentinel = document.getElementById('mt-sentinel');
    if (!sentinel || sentinel.dataset.observerSetup) return;
    sentinel.dataset.observerSetup = 'true';

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        if (hasMore && !isLoadingMore && scrollLoadCount < MAX_SCROLL_LOADS) {
          fetchNextPage(false);
        } else if (scrollLoadCount >= MAX_SCROLL_LOADS) {
          showLoadMoreButton();
        }
      });
    }, { rootMargin: '100px 0px', threshold: 0.1 });
    observer.observe(sentinel);

    const loadMoreBtn = document.getElementById('mt-load-more-button');
    if (loadMoreBtn) {
      loadMoreBtn.addEventListener('click', () => {
        loadMoreBtn.hidden = true;
        fetchNextPage(true);
      });
    }

    autoLoadIfSentinelVisible(true);
  }

  // --- Foreground update checks ---
  function startUpdateChecks() {
    if (!visibilityBound) {
      visibilityBound = true;
      document.addEventListener('visibilitychange', toggleUpdateCheck);
    }
    toggleUpdateCheck();
  }

  function toggleUpdateCheck() {
    if (updateTimer) {
      clearInterval(updateTimer);
      updateTimer = null;
    }
    if (document.visibilityState === 'visible') {
      if (Date.now() - lastFirstPageCheckAt > UPDATE_CHECK_THROTTLE) {
        fetchFirstPage(true).then((result) => {
          if (result.status === 'updated' && result.data && !feedRendered) {
            renderFeed(result.data);
            setupInfiniteScroll();
          }
        });
      }
      updateTimer = setInterval(() => {
        fetchFirstPage(true);
      }, UPDATE_INTERVAL);
    }
  }

  // --- Lightbox scroll lock ---
  function setupLightboxScrollLock() {
    const observer = new MutationObserver(() => {
      const hasLightbox = document.querySelector('.view-image') !== null;
      if (hasLightbox) {
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
      } else {
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // --- Initialization ---
  function bindGlobalEvents() {
    const placeholder = document.getElementById('mt-update-button-placeholder');
    if (placeholder) {
      placeholder.addEventListener('click', (event) => {
        if (event.target.closest('[data-load-new]')) loadNewContent();
      });
    }

    const wrapper = document.getElementById('mt-posts-wrapper');
    if (wrapper) {
      wrapper.addEventListener('click', (event) => {
        const retryBtn = event.target.closest('[data-retry-fetch]');
        if (retryBtn) initialFetch();
      });
    }

    if (typeof DESKTOP_MEDIA.addEventListener === 'function') {
      DESKTOP_MEDIA.addEventListener('change', (event) => {
        const next = event.matches;
        if (next === layoutDesktop) return;
        layoutDesktop = next;
        if (loadedPosts.length > 0) renderFeed(loadedPosts);
      });
    } else if (typeof DESKTOP_MEDIA.addListener === 'function') {
      DESKTOP_MEDIA.addListener((event) => {
        const next = event.matches;
        if (next === layoutDesktop) return;
        layoutDesktop = next;
        if (loadedPosts.length > 0) renderFeed(loadedPosts);
      });
    }
  }

  function init() {
    layoutDesktop = DESKTOP_MEDIA.matches;
    bindFeedEvents();
    bindGlobalEvents();
    setupInfiniteScroll();
    setupLightboxScrollLock();

    const seed = readSeed();
    const cache = readCache();
    const pending = readPending();
    const now = Date.now();

    let initialData = null;
    let cacheInfo = null;
    let promotePending = false;
    let pendingForDisplay = null;

    const cacheFresh = cache && (now - (cache.timestamp || 0) < CACHE_LIFETIME);
    const seedTime = seed && seed.generated_at ? Date.parse(seed.generated_at) : 0;
    const seedStatuses = seed && Array.isArray(seed.statuses) && seed.statuses.length > 0 ? seed.statuses : null;

    if (cacheFresh) {
      if (seedStatuses && seedTime > (cache.timestamp || 0) + 1000) {
        initialData = seedStatuses;
        cacheInfo = { data: seedStatuses, timestamp: seedTime || now, etag: cache.etag || null };
      } else {
        initialData = cache.data;
        cacheInfo = cache;
      }
      if (pending) {
        const pendingFirst = pending.data[0] && pending.data[0].id;
        const initialFirst = initialData[0] && initialData[0].id;
        pendingForDisplay = pendingFirst && pendingFirst !== initialFirst ? pending : null;
      }
    } else if (pending) {
      initialData = pending.data;
      cacheInfo = pending;
      promotePending = true;
    } else if (seedStatuses) {
      initialData = seedStatuses;
      cacheInfo = {
        data: seedStatuses,
        timestamp: seedTime || now,
        etag: cache && cache.etag ? cache.etag : null,
      };
    }

    if (initialData) {
      renderFeed(initialData);
      if (cacheInfo) writeCache(cacheInfo);
      if (promotePending) {
        removePending();
      } else if (pending) {
        if (pendingForDisplay) {
          const knownIds = new Set(initialData.map((post) => post.id));
          const newCount = pendingForDisplay.data.filter((post) => post && !knownIds.has(post.id)).length;
          showUpdateButton(newCount);
        } else {
          removePending();
        }
      }
      startUpdateChecks();
      autoLoadIfSentinelVisible(true);
    } else {
      // No snapshot or cache: fetch first page once, then render.
      initialFetch();
    }

    if (!relativeTimeTimer) {
      relativeTimeTimer = setInterval(updateRelativeTimes, 60000);
    }

    window.setTimeout(() => {
      if (!feedRendered && !document.querySelector('#mt-posts-wrapper .whisper-error')) {
        renderError(true);
      }
    }, 30000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
