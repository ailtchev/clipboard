<template>
  <a class="skip-link" href="#saved-entries">Skip to saved entries</a>
  <main class="app-shell">
    <header class="app-header">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true"><i class="bi bi-clipboard2-check"></i></span>
        <div>
          <h1>Clippy</h1>
          <p>Your shared clipboard, ready everywhere.</p>
        </div>
      </div>
      <div class="header-actions">
        <button class="guide-button" type="button" aria-haspopup="dialog" @click="$refs.guide.open()">
          <i class="bi bi-question-circle" aria-hidden="true"></i> Guide
        </button>
        <span class="version-badge" aria-label="Application version">v{{ version }}</span>
        <button class="theme-toggle" type="button" :aria-label="darkMode ? 'Switch to light mode' : 'Switch to dark mode'" @click="toggleTheme">
          <i :class="darkMode ? 'bi bi-sun' : 'bi bi-moon'" aria-hidden="true"></i>
        </button>
      </div>
    </header>

    <section class="workspace" :class="{ 'composer-collapsed': composerCollapsed }">
      <section id="saved-entries" class="entries-panel" aria-labelledby="entries-title" tabindex="-1">
        <div class="panel-heading">
          <div>
            <span class="eyebrow">Library<template v-if="retention && retention !== 'off'"> · kept {{ retention }}</template></span>
            <h2 id="entries-title">Saved entries</h2>
          </div>
          <div class="heading-actions">
            <div class="search-box">
              <i class="bi bi-search" aria-hidden="true"></i>
              <input type="search" v-model="searchQuery" placeholder="Search..." aria-label="Search entries">
            </div>
            <button
              class="refresh-toggle"
              :class="{ 'is-active': autoRefresh }"
              type="button"
              :aria-pressed="autoRefresh"
              :title="autoRefresh ? 'Auto-refresh on (every 3 s) — click to stop' : 'Auto-refresh off — click to refresh every 3 s'"
              @click="toggleAutoRefresh"
            >
              <i class="bi bi-arrow-repeat" aria-hidden="true"></i>
              <span class="refresh-text">Auto-refresh</span>
            </button>
            <span class="entry-count" :aria-label="`${messages.length} saved entries`">{{ messages.length }}</span>
          </div>
        </div>

        <div class="entries-scroll" ref="chatMessages" aria-live="polite">
          <TransitionGroup v-if="filteredMessages.length" name="entry-list" tag="div" class="entries-list">
            <ChatMessage
              v-for="message in filteredMessages"
              :key="message.id"
              :id="message.id"
              :message="message.message"
              :created-at="message.created_at"
              :mono="Boolean(message.mono)"
              :is-pinned="Boolean(message.is_pinned)"
              :files="message.files || []"
              @deleteMessage="deleteMessage"
              @toggleMono="toggleMono"
              @togglePin="togglePin"
            />
          </TransitionGroup>
          <div v-else-if="messages.length === 0" class="empty-state">
            <span class="empty-illustration" aria-hidden="true"><i class="bi bi-clipboard2-heart"></i></span>
            <h3>No saved entries yet</h3>
            <p>Create one in the composer to get started.</p>
          </div>
          <div v-else class="empty-state">
            <span class="empty-illustration" aria-hidden="true"><i class="bi bi-search"></i></span>
            <h3>No results found</h3>
            <p>We couldn't find anything matching "{{ searchQuery }}".</p>
          </div>
        </div>
      </section>

      <aside class="composer-panel" :class="{ 'is-collapsed': composerCollapsed }" aria-label="Entry composer">
        <button
          class="collapse-button"
          type="button"
          :aria-expanded="!composerCollapsed"
          aria-controls="composer-content"
          :aria-label="composerCollapsed ? 'Expand composer' : 'Collapse composer'"
          @click="toggleComposer"
        >
          <i :class="composerCollapsed ? 'bi bi-chevron-left' : 'bi bi-chevron-right'" aria-hidden="true"></i>
        </button>
        <div id="composer-content" class="composer-content" :inert="composerCollapsed" :aria-hidden="composerCollapsed">
          <div class="panel-heading composer-heading">
            <div>
              <span class="eyebrow">New entry</span>
              <h2>Compose</h2>
            </div>
            <span class="heading-icon" aria-hidden="true"><i class="bi bi-stars"></i></span>
          </div>
          <ChatInput :limits="limits" @sendMessage="addMessage" />
        </div>
      </aside>
    </section>
    <UserGuide ref="guide" :retention="retention" :limits="limits" />
    <div v-if="undoId !== null" class="undo-toast" role="status">
      <i class="bi bi-trash3" aria-hidden="true"></i>
      <span>Entry #{{ undoId }} deleted</span>
      <button class="undo-button" type="button" @click="undoDelete">Undo</button>
      <button class="toast-close" type="button" aria-label="Dismiss" @click="dismissUndo"><i class="bi bi-x-lg" aria-hidden="true"></i></button>
    </div>
  </main>
</template>

<script>
import ChatInput from './components/ChatInput.vue';
import ChatMessage from './components/ChatMessage.vue';
import UserGuide from './components/UserGuide.vue';

const APP_VERSION = __APP_VERSION__;
const AUTO_REFRESH_MS = 3000;
const AUTO_REFRESH_KEY = 'clippy.autoRefresh';
const UNDO_TOAST_MS = 8000;

// Fast 32-bit FNV-1a hash, only used to notice that an entry changed between two refreshes.
function textHash(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

function readAutoRefreshSetting() {
  try { return window.localStorage.getItem(AUTO_REFRESH_KEY) === '1'; } catch { return false; }
}

function writeAutoRefreshSetting(enabled) {
  try { window.localStorage.setItem(AUTO_REFRESH_KEY, enabled ? '1' : '0'); } catch { /* storage unavailable */ }
}

export default {
  name: 'App',
  components: { ChatInput, ChatMessage, UserGuide },
  data() {
    return {
      messages: [],
      composerCollapsed: false,
      version: APP_VERSION,
      darkMode: false,
      autoRefresh: readAutoRefreshSetting(),
      retention: '',
      limits: null,
      undoId: null,
      searchQuery: ''
    };
  },
  computed: {
    filteredMessages() {
      if (!this.searchQuery) return this.messages;
      const query = this.searchQuery.toLowerCase();

      return this.messages.filter(msg => {
        const document = new DOMParser().parseFromString(msg.message, 'text/html');
        const visibleText = document.body.textContent.toLowerCase();
        const fileNames = (msg.files || []).map((file) => file.name.toLowerCase()).join(' ');
        return visibleText.includes(query) || fileNames.includes(query);
      });
    }
  },
  created() {
    this.refreshTimer = null;
    this.undoTimer = null;
    this.fetchInFlight = false;
  },
  methods: {
    async fetchMessages() {
      if (this.fetchInFlight) return;
      this.fetchInFlight = true;
      try {
        const response = await fetch('api/messages', { cache: 'no-store' });
        if (!response.ok) throw new Error(`Load failed (${response.status})`);
        const rows = await response.json();
        // Any visible change counts: text, flags and attached files (search also matches file names).
        const signature = (list) => list.map((entry) => [
          entry.id, entry.mono ? 1 : 0, entry.is_pinned ? 1 : 0, textHash(entry.message),
          (entry.files || []).map((file) => `${file.id}/${file.name}/${file.size}`).join('|'),
        ].join(':')).join('\n');
        if (signature(rows) !== signature(this.messages)) {
          this.messages = rows;
          this.fetchConfig(); // storage use may have changed
        }
      } catch (error) {
        console.error('Unable to fetch entries:', error);
      } finally {
        this.fetchInFlight = false;
      }
    },
    toggleAutoRefresh() {
      this.autoRefresh = !this.autoRefresh;
      writeAutoRefreshSetting(this.autoRefresh);
      this.applyAutoRefresh();
      if (this.autoRefresh) this.fetchMessages();
    },
    applyAutoRefresh() {
      window.clearInterval(this.refreshTimer);
      this.refreshTimer = null;
      if (this.autoRefresh) {
        this.refreshTimer = window.setInterval(() => {
          if (!document.hidden) this.fetchMessages();
        }, AUTO_REFRESH_MS);
      }
    },
    onVisibilityChange() {
      if (this.autoRefresh && !document.hidden) this.fetchMessages();
    },
    addMessage(message) {
      this.fetchConfig();
      this.messages.push(message);
      this.sortMessages();
      this.scrollToTop();
    },
    async deleteMessage(messageId) {
      try {
        const response = await fetch(`api/messages/${messageId}`, { method: 'DELETE' });
        if (!response.ok && response.status !== 404) throw new Error(`Delete failed (${response.status})`);
        this.messages = this.messages.filter((message) => message.id !== messageId);
        if (response.ok) this.offerUndo(messageId);
      } catch (error) {
        console.error('Unable to delete entry:', error);
      }
    },
    offerUndo(messageId) {
      window.clearTimeout(this.undoTimer);
      this.undoId = messageId;
      this.undoTimer = window.setTimeout(this.dismissUndo, UNDO_TOAST_MS);
    },
    dismissUndo() {
      window.clearTimeout(this.undoTimer);
      this.undoId = null;
    },
    async undoDelete() {
      const messageId = this.undoId;
      this.dismissUndo();
      if (messageId === null) return;
      try {
        const response = await fetch(`api/messages/${messageId}/restore`, { method: 'PUT' });
        if (!response.ok) throw new Error(`Restore failed (${response.status})`);
        const entry = await response.json();
        this.messages = [...this.messages.filter((message) => message.id !== entry.id), entry];
        this.sortMessages();
      } catch (error) {
        console.error('Unable to restore entry:', error);
      }
    },
    async toggleMono(messageId, mono) {
      const target = this.messages.find((message) => message.id === messageId);
      if (!target) return;
      const previous = target.mono;
      target.mono = mono;
      try {
        const response = await fetch(`api/messages/${messageId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mono }),
        });
        if (!response.ok) throw new Error(`Update failed (${response.status})`);
      } catch (error) {
        target.mono = previous;
        console.error('Unable to update entry:', error);
      }
    },
    async fetchConfig() {
      try {
        const response = await fetch('api/config');
        if (!response.ok) return;
        const config = await response.json();
        this.retention = config.retention || '';
        if (config.maxFileBytes) {
          this.limits = {
            maxFileBytes: config.maxFileBytes,
            maxFilesBytes: config.maxFilesBytes,
            filesBytesUsed: config.filesBytesUsed,
            maxFilesPerEntry: config.maxFilesPerEntry,
          };
        }
      } catch { /* optional */ }
    },
    toggleComposer() {
      this.composerCollapsed = !this.composerCollapsed;
    },
    scrollToTop() {
      this.$nextTick(() => {
        const entries = this.$refs.chatMessages;
        if (entries) entries.scrollTo({ top: 0, behavior: 'smooth' });
      });
    },
    toggleTheme() {
      this.darkMode = !this.darkMode;
      document.documentElement.dataset.theme = this.darkMode ? 'dark' : '';
      try { localStorage.setItem('theme', this.darkMode ? 'dark' : 'light'); } catch { /* storage unavailable */ }
    },
    async togglePin(messageId, isPinned) {
      const target = this.messages.find((message) => message.id === messageId);
      if (!target) return;

      const previous = target.is_pinned;
      target.is_pinned = isPinned;

      this.sortMessages()

      try {
        const response = await fetch(`api/messages/${messageId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ is_pinned: isPinned }),
        });
        if (!response.ok) throw new Error(`Update failed (${response.status})`);
      } catch (error) {
        target.is_pinned = previous;
        this.sortMessages();
        console.error('Unable to update entry:', error);
      }
    },
    // Files dropped outside the composer would make the browser leave the page to open them.
    preventStrayFileDrop(event) {
      if (Array.from(event.dataTransfer?.types || []).includes('Files')) event.preventDefault();
    },
    sortMessages() {
      this.messages.sort((a, b) => {
        if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
        return b.id - a.id;
      });
    },
  },
  mounted() {
    try {
      const savedTheme = localStorage.getItem('theme');
      this.darkMode = savedTheme === 'dark'
          || (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch {
      this.darkMode = window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    document.documentElement.dataset.theme = this.darkMode ? 'dark' : '';
    this.fetchMessages();
    this.fetchConfig();
    this.applyAutoRefresh();
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('dragover', this.preventStrayFileDrop);
    window.addEventListener('drop', this.preventStrayFileDrop);
  },
  beforeUnmount() {
    window.clearInterval(this.refreshTimer);
    window.clearTimeout(this.undoTimer);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('dragover', this.preventStrayFileDrop);
    window.removeEventListener('drop', this.preventStrayFileDrop);
  },
};
</script>

<style>
:root {
  color-scheme: light;
  --bg: #effcf8;
  --surface: #ffffff;
  --surface-soft: #f4fbf9;
  --surface-hover: #e9f8f4;
  --border: #b8d8d0;
  --text: #12332e;
  --muted: #476b64;
  --placeholder: #657f79;
  --primary: #087f73;
  --primary-dark: #075e56;
  --primary-soft: #d6f5ec;
  --secondary: #e05a38;
  --secondary-soft: #fff0e9;
  --focus: #075e56;
  --focus-soft: rgba(8,127,115,.18);
  --danger: #b42318;
  --bg-gradient: linear-gradient(145deg, #edfff9 0%, #fff8ed 54%, #e7f7ff 100%);
  --panel-bg: rgba(255,255,255,.94);
  --h1-color: #0b4038;
  --version-badge: #8f321d;
  --shadow-soft: rgba(18,78,66,.06);
  --shadow-medium: rgba(22,88,74,.12);
  --shadow-primary: rgba(13,148,136,.25);
  --shadow-primary-hover: rgba(13,148,136,.32);
  --btn-disabled-bg: #e4e7ec;
  --btn-disabled-text: #667085;
  --pre-bg: #12332e;
  --pre-text: #effcf8;
  --border-highlight: #8bc9bb;
  --scrollbar-thumb: #7bb9ab;
  --editor-highlight: rgba(255,255,255,.75);
  --brand-gradient-end: #24a88f;
  --badge-border: #e8b69f;
  --count-border: #9bd8cb;
  --icon-color: #9a3e26;
  --undo-btn-bg: var(--primary-soft);
  --undo-btn-bg-hover: var(--surface-hover);
  --undo-btn-text: var(--pre-bg);
}
[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0e1a17;
  --surface: #16241f;
  --surface-soft: #1b2c26;
  --surface-hover: #22362f;
  --border: #2e4a42;
  --text: #e4f2ee;
  --muted: #9dbcb3;
  --placeholder: #6d8a82;
  --primary: #2bb3a3;
  --primary-dark: #7fd8cb;
  --primary-soft: #14332d;
  --secondary: #f08a6b;
  --secondary-soft: #3a211a;
  --focus: #7fd8cb;
  --focus-soft: rgba(43,179,163,.25);
  --danger: #f97066;
  --bg-gradient: linear-gradient(145deg, #0a1412 0%, #121916 54%, #0b1517 100%);
  --panel-bg: rgba(22,36,31,.94);
  --h1-color: #e4f2ee;
  --version-badge: #f08a6b;
  --shadow-soft: rgba(0,0,0,.25);
  --shadow-medium: rgba(0,0,0,.4);
  --shadow-primary: rgba(13,148,136,.15);
  --shadow-primary-hover: rgba(13,148,136,.25);
  --btn-disabled-bg: #22362f;
  --btn-disabled-text: #6d8a82;
  --pre-bg: #0a1412;
  --pre-text: #9dbcb3;
  --border-highlight: #7fd8cb;
  --scrollbar-thumb: #2e4a42;
  --editor-highlight: rgba(255,255,255,.05);
  --brand-gradient-end: #176b5b;
  --badge-border: #5c2415;
  --count-border: #1a423a;
  --icon-color: #f08a6b;
  --undo-btn-bg: var(--primary);
  --undo-btn-bg-hover: var(--primary-dark);
  --undo-btn-text: var(--bg);
}
* { box-sizing: border-box; }
html, body, #app { width: 100%; height: 100%; margin: 0; overflow: hidden; }
body { background: var(--bg-gradient); color: var(--text); font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
button { font: inherit; }
button:focus-visible, [contenteditable]:focus-visible, a:focus-visible { outline: 3px solid var(--focus); outline-offset: 3px; }
.skip-link { position: fixed; z-index: 100; top: 8px; left: 8px; padding: 10px 14px; border-radius: 10px; color: #fff; background: var(--primary-dark); transform: translateY(-150%); transition: transform .18s ease; }
.skip-link:focus { transform: translateY(0); }
.app-shell { height: 100dvh; display: flex; flex-direction: column; padding: 18px; gap: 14px; }
.app-header { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; min-height: 58px; padding: 0 4px; }
.brand { display: flex; align-items: center; gap: 13px; min-width: 0; }
.brand-mark { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 14px; color: #fff; background: linear-gradient(145deg, var(--primary), var(--brand-gradient-end)); box-shadow: 0 10px 26px var(--shadow-primary); font-size: 21px; }
h1, h2, h3, p { margin: 0; }
h1 { color: var(--h1-color); font-size: 21px; font-weight: 750; letter-spacing: -.45px; }
.brand p { color: var(--muted); font-size: 13px; margin-top: 2px; }
.header-actions { align-self: flex-start; display: flex; align-items: center; gap: 10px; }
.guide-button { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border: 1px solid var(--count-border); border-radius: 999px; color: var(--primary-dark); background: var(--panel-bg); font-size: 12px; font-weight: 700; cursor: pointer; transition: color .18s ease, background .18s ease; }
.guide-button:hover { color: #fff; background: var(--primary); border-color: var(--primary); }
.version-badge { padding: 6px 10px; border: 1px solid var(--badge-border); border-radius: 999px; background: var(--secondary-soft); color: var(--version-badge); font: 700 11px/1 ui-monospace, monospace; }
.theme-toggle { display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border: 1px solid var(--border); border-radius: 999px; color: var(--primary-dark); background: var(--surface-soft); cursor: pointer; transition: color .2s ease, background .2s ease, transform .2s ease, border-color .2s ease; }
.theme-toggle:hover { color: #fff; background: var(--primary); border-color: var(--primary); transform: scale(1.05); }
.theme-toggle i { font-size: 1rem; }
.workspace { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(360px, 42%); gap: 14px; transition: grid-template-columns .35s cubic-bezier(.2,.8,.2,1); }
.workspace.composer-collapsed { grid-template-columns: minmax(0, 1fr) 56px; }
.entries-panel, .composer-panel { min-width: 0; min-height: 0; border: 1px solid var(--border); border-radius: 20px; background: var(--panel-bg); box-shadow: 0 18px 45px var(--shadow-medium); overflow: hidden; }
.entries-panel { display: flex; flex-direction: column; }
.panel-heading { display: flex; align-items: center; justify-content: space-between; flex: 0 0 auto; min-height: 76px; padding: 15px 20px; border-bottom: 1px solid var(--border); background: linear-gradient(90deg, var(--surface), var(--surface-soft)); }
.panel-heading h2 { font-size: 18px; font-weight: 740; letter-spacing: -.3px; }
.eyebrow { display: block; margin-bottom: 3px; color: var(--primary-dark); font-size: 10px; font-weight: 800; letter-spacing: .13em; text-transform: uppercase; }
.entry-count { display: grid; place-items: center; min-width: 30px; height: 30px; padding: 0 9px; border: 1px solid var(--count-border); border-radius: 999px; background: var(--primary-soft); color: var(--primary-dark); font-size: 12px; font-weight: 800; flex-shrink: 0; }
.heading-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.refresh-toggle { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 11px; border: 1px solid var(--border); border-radius: 999px; color: var(--muted); background: var(--surface-soft); font-size: 12px; font-weight: 700; cursor: pointer; transition: color .18s ease, background .18s ease, border-color .18s ease; white-space: nowrap; flex-shrink: 0; }
.refresh-toggle:hover { color: var(--primary-dark); border-color: var(--border-highlight); background: var(--surface-hover); }
.refresh-toggle.is-active { color: #fff; border-color: var(--primary); background: var(--primary); }
.refresh-toggle.is-active:hover { background: var(--primary-dark); }
.refresh-toggle.is-active .bi-arrow-repeat { animation: refresh-spin 3s linear infinite; }
@keyframes refresh-spin { to { transform: rotate(360deg); } }
.undo-toast { position: fixed; z-index: 50; left: 50%; bottom: 22px; transform: translateX(-50%); display: flex; align-items: center; gap: 12px; padding: 10px 10px 10px 16px; border-radius: 14px; color: #fff; background: var(--pre-bg); box-shadow: 0 14px 34px var(--shadow-medium); font-size: 13px; }
.undo-toast > .bi-trash3 { color: var(--secondary); }
.undo-button { padding: 6px 14px; border: 0; border-radius: 9px; color: var(--undo-btn-text); background: var(--undo-btn-bg); font-weight: 800; cursor: pointer; }
.undo-button:hover { background: var(--undo-btn-bg-hover); }
.toast-close { display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 8px; color: var(--muted); background: transparent; cursor: pointer; }
.toast-close:hover { color: #fff; background: var(--placeholder); }
.entries-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 16px; scroll-behavior: smooth; scrollbar-color: var(--scrollbar-thumb) transparent; }
/* One column that never grows past the panel: a wide entry must not widen every card (and push their buttons out of view). */
.entries-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
.empty-state { height: 100%; min-height: 220px; display: grid; place-content: center; justify-items: center; padding: 24px; text-align: center; color: var(--muted); }
.empty-illustration { display: grid; place-items: center; width: 68px; height: 68px; margin-bottom: 16px; border-radius: 22px; color: var(--primary-dark); background: linear-gradient(145deg, var(--primary-soft), var(--secondary-soft)); font-size: 30px; }
.empty-state h3 { color: var(--text); font-size: 16px; font-weight: 730; }
.empty-state p { margin-top: 6px; font-size: 13px; }
.composer-panel { position: relative; transition: width .35s ease, background-color .2s ease; }
.composer-content { height: 100%; display: flex; flex-direction: column; opacity: 1; transition: opacity .18s ease .12s; }
.composer-panel.is-collapsed .composer-content { opacity: 0; pointer-events: none; transition-delay: 0s; }
.composer-heading { padding-left: 22px; }
.heading-icon { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 11px; color: var(--icon-color); background: var(--secondary-soft); }
.collapse-button { position: absolute; z-index: 5; top: 50%; left: 0; width: 32px; height: 58px; transform: translate(-50%, -50%); display: grid; place-items: center; border: 1px solid #83c5b6; border-radius: 11px; color: var(--primary-dark); background: var(--surface); box-shadow: 0 7px 20px var(--shadow-medium); cursor: pointer; transition: color .2s ease, background .2s ease, transform .2s ease; }
.collapse-button:hover { color: #fff; background: var(--primary); transform: translate(-50%, -50%) scale(1.05); }
.composer-panel.is-collapsed .collapse-button { left: 50%; }
.entry-list-enter-active, .entry-list-leave-active { transition: opacity .22s ease, transform .22s ease; }
.entry-list-enter-from { opacity: 0; transform: translateY(-8px); }
.entry-list-leave-to { opacity: 0; transform: translateY(8px); }
.entry-list-move { transition: transform .22s ease; }
.search-box { display: flex; align-items: center; gap: 6px; padding: 0 12px; height: 30px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface-soft); color: var(--muted); transition: border-color .18s ease, background .18s ease, box-shadow .18s ease; }
.search-box:focus-within { border-color: var(--primary); background: var(--surface); box-shadow: 0 0 0 3px var(--focus-soft); }
.search-box input { border: 0; background: transparent; color: var(--text); font-size: 12px; font-weight: 500; width: 100px; outline: none; transition: width .2s ease; }
.search-box input::placeholder { color: var(--placeholder); }
.search-box input:focus { width: 160px; }
@media (max-width: 760px) {
  html, body, #app { overflow: auto; }
  .app-shell { min-height: 100dvh; height: auto; padding: 10px; }
  .brand p { display: none; }
  .workspace, .workspace.composer-collapsed { display: flex; flex-direction: column; }
  .entries-panel { min-height: 45dvh; }
  .composer-panel { min-height: 48dvh; }
  .composer-panel.is-collapsed { min-height: 52px; height: 52px; }
  .collapse-button, .composer-panel.is-collapsed .collapse-button { top: 0; left: 50%; width: 58px; height: 32px; transform: translate(-50%, -50%) rotate(90deg); }
  .collapse-button:hover { transform: translate(-50%, -50%) rotate(90deg) scale(1.05); }
  .search-box input { width: 70px; }
  .search-box input:focus { width: 110px; }
}
@media (max-width: 950px) {
  .refresh-text { display: none; }
  .search-box input { width: 70px; }
  .search-box input:focus { width: 110px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { scroll-behavior: auto !important; transition-duration: .01ms !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; }
}
@media (forced-colors: active) { .brand-mark, .heading-icon, .empty-illustration { forced-color-adjust: none; } }
</style>
