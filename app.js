(() => {
  "use strict";

  const FEEDS = [
    {
      id: "gnews-kr-world",
      name: "Google 뉴스 (국제)",
      category: "international",
      lang: "ko",
      url: "https://news.google.com/rss/headlines/section/topic/WORLD?hl=ko&gl=KR&ceid=KR:ko",
    },
    {
      id: "gnews-kr-business",
      name: "Google 뉴스 (경제)",
      category: "economy",
      lang: "ko",
      url: "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=ko&gl=KR&ceid=KR:ko",
    },
    {
      id: "bbc-world",
      name: "BBC World",
      category: "international",
      lang: "en",
      url: "https://feeds.bbci.co.uk/news/world/rss.xml",
    },
    {
      id: "cnbc-economy",
      name: "CNBC Economy",
      category: "economy",
      lang: "en",
      url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258",
    },
  ];

  const RSS2JSON_BASE = "https://api.rss2json.com/v1/api.json?rss_url=";
  const SNAPSHOT_URL = "./data/news.json";
  const STORAGE_KEY = "global-wire-prefs-v1";

  const state = {
    items: [],
    updatedAt: null,
    sourceMode: "loading",
    category: "all",
    lang: "all",
    query: "",
    autoRefreshMs: 600000,
    timerId: null,
  };

  const dom = {
    liveStatus: document.getElementById("liveStatus"),
    liveStatusText: document.getElementById("liveStatusText"),
    kstClock: document.getElementById("kstClock"),
    todayDate: document.getElementById("todayDate"),
    lastUpdatedMeta: document.getElementById("lastUpdatedMeta"),
    autoRefreshSelect: document.getElementById("autoRefreshSelect"),
    refreshBtn: document.getElementById("refreshBtn"),
    tabs: Array.from(document.querySelectorAll(".tab")),
    langBtns: Array.from(document.querySelectorAll(".lang-btn")),
    searchInput: document.getElementById("searchInput"),
    countAll: document.getElementById("countAll"),
    countIntl: document.getElementById("countIntl"),
    countEcon: document.getElementById("countEcon"),
    noticeBanner: document.getElementById("noticeBanner"),
    leadSection: document.getElementById("leadSection"),
    newsContent: document.getElementById("newsContent"),
    emptyState: document.getElementById("emptyState"),
    resetFiltersBtn: document.getElementById("resetFiltersBtn"),
    sourceSummary: document.getElementById("sourceSummary"),
  };

  function loadPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      if (["all", "international", "economy"].includes(saved.category)) {
        state.category = saved.category;
      }
      if (["all", "ko", "en"].includes(saved.lang)) {
        state.lang = saved.lang;
      }
      if ([0, 300000, 600000].includes(Number(saved.autoRefreshMs))) {
        state.autoRefreshMs = Number(saved.autoRefreshMs);
      }
    } catch {
      // Ignore storage errors
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          category: state.category,
          lang: state.lang,
          autoRefreshMs: state.autoRefreshMs,
        })
      );
    } catch {
      // Ignore storage errors
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function stripHtml(raw) {
    if (!raw) return "";
    const doc = new DOMParser().parseFromString(raw, "text/html");
    return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
  }

  function splitTitleSource(title, fallbackSource) {
    const clean = (title || "").trim();
    const idx = clean.lastIndexOf(" - ");
    if (idx > 8 && clean.length - idx - 3 <= 40) {
      return {
        title: clean.slice(0, idx).trim(),
        source: clean.slice(idx + 3).trim() || fallbackSource,
      };
    }
    return { title: clean, source: fallbackSource };
  }

  function formatRelativeTime(iso) {
    if (!iso) return "방금 전";
    const time = Date.parse(iso);
    if (Number.isNaN(time)) return "";
    const diffSec = Math.floor((Date.now() - time) / 1000);
    if (diffSec < 60) return "방금 전";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}분 전`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour}시간 전`;
    const diffDay = Math.floor(diffHour / 24);
    if (diffDay < 7) return `${diffDay}일 전`;
    return new Intl.DateTimeFormat("ko-KR", {
      month: "short",
      day: "numeric",
    }).format(new Date(time));
  }

  function formatKstTimestamp(iso) {
    if (!iso) return "--";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "--";
    return (
      new Intl.DateTimeFormat("ko-KR", {
        timeZone: "Asia/Seoul",
        month: "long",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(d) + " KST"
    );
  }

  function updateClock() {
    const now = new Date();
    dom.kstClock.textContent =
      new Intl.DateTimeFormat("ko-KR", {
        timeZone: "Asia/Seoul",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(now) + " KST";

    dom.todayDate.textContent = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
    }).format(now);
  }

  function setStatus(mode, text) {
    dom.liveStatus.classList.remove("is-loading", "is-offline");
    if (mode === "loading") dom.liveStatus.classList.add("is-loading");
    if (mode === "offline") dom.liveStatus.classList.add("is-offline");
    dom.liveStatusText.textContent = text;
  }

  function showNotice(message) {
    if (!message) {
      dom.noticeBanner.hidden = true;
      dom.noticeBanner.textContent = "";
      return;
    }
    dom.noticeBanner.textContent = message;
    dom.noticeBanner.hidden = false;
  }

  function safeUrl(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.href;
      }
    } catch {
      // Invalid URL
    }
    return "#";
  }

  function deduplicateAndSort(items) {
    const seen = new Set();
    const unique = [];
    for (const item of items) {
      if (!item || !item.title || !item.link) continue;
      const key = item.title.toLowerCase().replace(/\W+/g, "").slice(0, 48);
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      unique.push(item);
    }
    unique.sort((a, b) => {
      const ta = Date.parse(a.publishedAt || "") || 0;
      const tb = Date.parse(b.publishedAt || "") || 0;
      return tb - ta;
    });
    return unique;
  }

  async function fetchSnapshot() {
    const resp = await fetch(`${SNAPSHOT_URL}?t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    if (!Array.isArray(data.items) || data.items.length === 0) {
      throw new Error("Empty snapshot");
    }
    return {
      items: deduplicateAndSort(data.items),
      updatedAt: data.updatedAt || new Date().toISOString(),
      feeds: data.feeds || [],
    };
  }

  async function fetchFeedLive(feed) {
    const endpoint = `${RSS2JSON_BASE}${encodeURIComponent(feed.url)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const resp = await fetch(endpoint, { signal: controller.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = await resp.json();
      if (json.status !== "ok" || !Array.isArray(json.items)) {
        throw new Error(json.message || "Invalid feed response");
      }
      return json.items.slice(0, 18).map((entry, idx) => {
        const rawTitle = stripHtml(entry.title);
        const { title, source } = splitTitleSource(
          rawTitle,
          entry.author || feed.name
        );
        let summary = stripHtml(entry.description || entry.content || "");
        if (summary.toLowerCase().startsWith(title.slice(0, 24).toLowerCase())) {
          summary = "";
        }
        if (summary.length > 180) {
          summary = summary.slice(0, 177).trim() + "…";
        }
        const parsedDate = entry.pubDate
          ? new Date(entry.pubDate.replace(" ", "T") + (entry.pubDate.includes("Z") ? "" : "Z"))
          : new Date();
        const iso = Number.isNaN(parsedDate.getTime())
          ? ""
          : parsedDate.toISOString();
        return {
          id: `${feed.id}-${idx}-${title.slice(0, 12)}`,
          title,
          link: entry.link,
          source: source || feed.name,
          feed: feed.id,
          category: feed.category,
          lang: feed.lang,
          summary,
          publishedAt: iso,
        };
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  async function fetchAllLive() {
    const results = await Promise.allSettled(FEEDS.map(fetchFeedLive));
    const merged = [];
    let okCount = 0;
    results.forEach((result) => {
      if (result.status === "fulfilled" && result.value.length > 0) {
        okCount += 1;
        merged.push(...result.value);
      }
    });
    if (okCount === 0) {
      throw new Error("All live RSS feeds failed");
    }
    return {
      items: deduplicateAndSort(merged),
      updatedAt: new Date().toISOString(),
      okCount,
      totalFeeds: FEEDS.length,
    };
  }

  function getFilteredItems() {
    const q = state.query.trim().toLowerCase();
    return state.items.filter((item) => {
      if (state.category !== "all" && item.category !== state.category) {
        return false;
      }
      if (state.lang !== "all" && item.lang !== state.lang) {
        return false;
      }
      if (q) {
        const haystack = `${item.title} ${item.summary} ${item.source}`.toLowerCase();
        return haystack.includes(q);
      }
      return true;
    });
  }

  function categoryLabel(cat) {
    return cat === "economy" ? "경제" : "국제";
  }

  function updateCounts() {
    const langFiltered = state.items.filter(
      (i) => state.lang === "all" || i.lang === state.lang
    );
    const intlCount = langFiltered.filter((i) => i.category === "international").length;
    const econCount = langFiltered.filter((i) => i.category === "economy").length;
    dom.countAll.textContent = langFiltered.length;
    dom.countIntl.textContent = intlCount;
    dom.countEcon.textContent = econCount;
  }

  function renderLead(items) {
    const shouldShowLead =
      state.category === "all" && !state.query.trim() && items.length >= 4;
    if (!shouldShowLead) {
      dom.leadSection.hidden = true;
      dom.leadSection.innerHTML = "";
      return new Set();
    }

    const lead = items[0];
    const side = items.slice(1, 4);
    const usedIds = new Set([lead.id, ...side.map((s) => s.id)]);

    dom.leadSection.innerHTML = `
      <article class="lead-primary">
        <div>
          <div class="lead-primary__kicker">
            <span class="cat-tag cat-tag--${escapeHtml(lead.category)}">${categoryLabel(lead.category)}</span>
            <span class="lang-tag">${lead.lang === "ko" ? "KR" : "EN"}</span>
            <span class="mono-text" style="font-size:12px;color:var(--ink-muted);">${escapeHtml(formatRelativeTime(lead.publishedAt))}</span>
          </div>
          <h2 class="lead-primary__title">
            <a href="${escapeHtml(safeUrl(lead.link))}" target="_blank" rel="noopener noreferrer">
              ${escapeHtml(lead.title)}
            </a>
          </h2>
          ${lead.summary ? `<p class="lead-primary__summary">${escapeHtml(lead.summary)}</p>` : ""}
        </div>
        <div class="lead-primary__footer">
          <span><strong>${escapeHtml(lead.source)}</strong></span>
          <a class="read-link" href="${escapeHtml(safeUrl(lead.link))}" target="_blank" rel="noopener noreferrer">원문 보기 ↗</a>
        </div>
      </article>
      <aside class="lead-side">
        <h3 class="lead-side__heading">주요 속보</h3>
        ${side
          .map(
            (item) => `
          <article class="lead-side__item">
            <div class="wire-item__meta">
              <span class="cat-tag cat-tag--${escapeHtml(item.category)}">${categoryLabel(item.category)}</span>
              <span class="wire-item__source">${escapeHtml(item.source)}</span>
              <span class="mono-text">${escapeHtml(formatRelativeTime(item.publishedAt))}</span>
            </div>
            <h4 class="lead-side__title">
              <a href="${escapeHtml(safeUrl(item.link))}" target="_blank" rel="noopener noreferrer">
                ${escapeHtml(item.title)}
              </a>
            </h4>
          </article>
        `
          )
          .join("")}
      </aside>
    `;
    dom.leadSection.hidden = false;
    return usedIds;
  }

  function renderWireItem(item) {
    return `
      <li class="wire-item wire-item--${escapeHtml(item.category)}">
        <div class="wire-item__meta">
          <span class="wire-item__source">${escapeHtml(item.source)}</span>
          <span class="lang-tag">${item.lang === "ko" ? "KR" : "EN"}</span>
          <span class="mono-text">${escapeHtml(formatRelativeTime(item.publishedAt))}</span>
        </div>
        <h3 class="wire-item__title">
          <a href="${escapeHtml(safeUrl(item.link))}" target="_blank" rel="noopener noreferrer">
            ${escapeHtml(item.title)}
          </a>
        </h3>
        ${item.summary ? `<p class="wire-item__summary">${escapeHtml(item.summary)}</p>` : ""}
      </li>
    `;
  }

  function renderNewsCard(item) {
    return `
      <article class="news-card">
        <div>
          <div class="wire-item__meta">
            <span class="cat-tag cat-tag--${escapeHtml(item.category)}">${categoryLabel(item.category)}</span>
            <span class="lang-tag">${item.lang === "ko" ? "KR" : "EN"}</span>
            <span class="mono-text">${escapeHtml(formatRelativeTime(item.publishedAt))}</span>
          </div>
          <h3 class="news-card__title">
            <a href="${escapeHtml(safeUrl(item.link))}" target="_blank" rel="noopener noreferrer">
              ${escapeHtml(item.title)}
            </a>
          </h3>
          ${item.summary ? `<p class="news-card__summary">${escapeHtml(item.summary)}</p>` : ""}
        </div>
        <div class="news-card__footer">
          <span><strong>${escapeHtml(item.source)}</strong></span>
          <a class="read-link" href="${escapeHtml(safeUrl(item.link))}" target="_blank" rel="noopener noreferrer">원문 ↗</a>
        </div>
      </article>
    `;
  }

  function render() {
    updateCounts();

    dom.tabs.forEach((tab) => {
      const active = tab.dataset.category === state.category;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    dom.langBtns.forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.lang === state.lang);
    });
    dom.autoRefreshSelect.value = String(state.autoRefreshMs);

    const filtered = getFilteredItems();

    if (filtered.length === 0) {
      dom.leadSection.hidden = true;
      dom.newsContent.innerHTML = "";
      dom.emptyState.hidden = state.items.length === 0;
      if (state.items.length > 0) {
        dom.emptyState.hidden = false;
      }
      return;
    }

    dom.emptyState.hidden = true;
    const usedIds = renderLead(filtered);
    const remaining = filtered.filter((item) => !usedIds.has(item.id));

    if (state.category === "all" && !state.query.trim()) {
      const intlItems = remaining.filter((i) => i.category === "international");
      const econItems = remaining.filter((i) => i.category === "economy");

      dom.newsContent.innerHTML = `
        <div class="dual-columns">
          <div>
            <div class="column-header column-header--international">
              <h2 class="column-header__title">국제 뉴스</h2>
              <span class="column-header__sub mono-text">${intlItems.length}건</span>
            </div>
            <ul class="wire-list">
              ${intlItems.map(renderWireItem).join("")}
            </ul>
          </div>
          <div>
            <div class="column-header column-header--economy">
              <h2 class="column-header__title">경제 · 금융</h2>
              <span class="column-header__sub mono-text">${econItems.length}건</span>
            </div>
            <ul class="wire-list">
              ${econItems.map(renderWireItem).join("")}
            </ul>
          </div>
        </div>
      `;
    } else {
      dom.newsContent.innerHTML = `
        <div class="cards-grid">
          ${remaining.map(renderNewsCard).join("")}
        </div>
      `;
    }
  }

  async function loadNews({ forceLive = false } = {}) {
    setStatus("loading", forceLive ? "실시간 피드 수신 중…" : "최신 뉴스 불러오는 중…");
    dom.refreshBtn.disabled = true;
    dom.refreshBtn.classList.add("is-spinning");

    let loaded = false;

    if (!forceLive) {
      try {
        const snapshot = await fetchSnapshot();
        state.items = snapshot.items;
        state.updatedAt = snapshot.updatedAt;
        state.sourceMode = "snapshot";
        showNotice("");
        dom.lastUpdatedMeta.textContent = `마지막 집계: ${formatKstTimestamp(snapshot.updatedAt)} · 총 ${snapshot.items.length}건`;
        dom.sourceSummary.textContent = `스냅샷 기준 · ${snapshot.items.length}건`;
        setStatus("ok", "최신 뉴스 연결됨");
        render();
        loaded = true;
      } catch {
        // Fallback directly to live RSS proxy fetch
      }
    }

    if (!loaded || forceLive) {
      try {
        const live = await fetchAllLive();
        state.items = live.items;
        state.updatedAt = live.updatedAt;
        state.sourceMode = "live";
        showNotice("");
        dom.lastUpdatedMeta.textContent = `실시간 갱신: ${formatKstTimestamp(live.updatedAt)} · 총 ${live.items.length}건`;
        dom.sourceSummary.textContent = `실시간 RSS (${live.okCount}/${live.totalFeeds})`;
        setStatus("ok", "실시간 연결됨");
        render();
        loaded = true;
      } catch {
        if (loaded) {
          showNotice("실시간 RSS 서버 응답이 지연되어 최근 집계된 뉴스를 유지합니다.");
          setStatus("ok", "집계 뉴스 표시 중");
        } else {
          showNotice(
            "현재 뉴스 피드에 연결할 수 없습니다. 잠시 후 '실시간 갱신' 버튼을 눌러 다시 시도해 주세요."
          );
          setStatus("offline", "연결 지연");
          dom.newsContent.innerHTML = "";
          dom.emptyState.hidden = false;
        }
      }
    }

    dom.refreshBtn.disabled = false;
    dom.refreshBtn.classList.remove("is-spinning");
  }

  function scheduleAutoRefresh() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
    if (state.autoRefreshMs > 0) {
      state.timerId = setInterval(() => {
        loadNews({ forceLive: true });
      }, state.autoRefreshMs);
    }
  }

  function bindEvents() {
    dom.tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        state.category = tab.dataset.category;
        savePrefs();
        render();
      });
    });

    dom.langBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        state.lang = btn.dataset.lang;
        savePrefs();
        render();
      });
    });

    dom.searchInput.addEventListener("input", (e) => {
      state.query = e.target.value;
      render();
    });

    dom.autoRefreshSelect.addEventListener("change", (e) => {
      state.autoRefreshMs = Number(e.target.value);
      savePrefs();
      scheduleAutoRefresh();
    });

    dom.refreshBtn.addEventListener("click", () => {
      loadNews({ forceLive: true });
    });

    dom.resetFiltersBtn.addEventListener("click", () => {
      state.category = "all";
      state.lang = "all";
      state.query = "";
      dom.searchInput.value = "";
      savePrefs();
      render();
    });
  }

  function init() {
    loadPrefs();
    updateClock();
    setInterval(updateClock, 1000);
    bindEvents();
    scheduleAutoRefresh();
    loadNews({ forceLive: false });
  }

  init();
})();
