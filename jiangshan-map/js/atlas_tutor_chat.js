/* Local tutor session archive: IndexedDB first, in-memory fallback. No uploads, JSON export/import only. GPL-3.0. */
(function (root) {
  'use strict';
  const DB_NAME = 'jiangshan-tutor', VERSION = 1, SESSIONS = 'sessions', MESSAGES = 'messages';
  const MAX_SESSIONS = 200, MAX_MESSAGES = 400, MAX_CONTENT = 4000, MAX_SOURCES = 16, MAX_TITLE = 120;
  const ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
  const fail = detail => { throw new Error(`会话存档无效：${detail}`); };
  const newId = () => `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const titleOf = content => {
    const text = String(content || '').replace(/\s+/g, ' ').trim();
    return (text || '新对话').slice(0, 40);
  };
  function validateSource(source, at) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) fail(`第 ${at + 1} 个来源不是对象`);
    for (const key of Object.keys(source)) if (!['id', 'kind', 'title', 'url'].includes(key)) fail(`来源含未知字段 ${key}`);
    if (typeof source.id !== 'string' || !source.id || source.id.length > 20) fail('来源编号无效');
    if (!['evidence', 'web'].includes(source.kind)) fail('来源类型无效');
    if (typeof source.title !== 'string' || source.title.length > 160) fail('来源标题无效');
    if (source.url !== null && (typeof source.url !== 'string' || source.url.length > 1800)) fail('来源链接无效');
    return { id: source.id, kind: source.kind, title: source.title, url: source.url ?? null };
  }
  function validateMessage(message, at) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) fail(`第 ${at + 1} 条消息不是对象`);
    for (const key of Object.keys(message)) if (!['id', 'role', 'content', 'sources', 'evidenceIds', 'createdAt'].includes(key)) fail(`消息含未知字段 ${key}`);
    if (typeof message.id !== 'string' || !message.id || message.id.length > 80) fail('消息编号无效');
    if (!['user', 'assistant'].includes(message.role)) fail('消息角色无效');
    if (typeof message.content !== 'string' || message.content.length > MAX_CONTENT) fail('消息正文过长');
    if (!Number.isFinite(message.createdAt)) fail('消息时间无效');
    const sources = Array.isArray(message.sources) ? message.sources.slice(0, MAX_SOURCES).map(validateSource) : [];
    const evidenceIds = Array.isArray(message.evidenceIds) ? message.evidenceIds.slice(0, 10) : [];
    for (const id of evidenceIds) if (typeof id !== 'string' || id.length > 4096) fail('证据编号无效');
    return { id: message.id, role: message.role, content: message.content, sources, evidenceIds, createdAt: message.createdAt };
  }
  function validateSession(session, index) {
    if (!session || typeof session !== 'object' || Array.isArray(session)) fail(`第 ${index + 1} 个会话不是对象`);
    for (const key of Object.keys(session)) if (!['id', 'title', 'createdAt', 'updatedAt', 'identity', 'messages'].includes(key)) fail(`会话含未知字段 ${key}`);
    if (typeof session.id !== 'string' || !ID_PATTERN.test(session.id)) fail('会话编号无效');
    if (typeof session.title !== 'string' || !session.title.trim() || session.title.length > MAX_TITLE) fail('会话标题无效');
    if (!Number.isFinite(session.createdAt) || !Number.isFinite(session.updatedAt)) fail('会话时间无效');
    if (session.identity !== undefined && (typeof session.identity !== 'string' || session.identity.length > 40)) fail('身份字段无效');
    if (!Array.isArray(session.messages) || session.messages.length > MAX_MESSAGES) fail('消息数量超出上限');
    return { id: session.id, title: session.title, createdAt: session.createdAt, updatedAt: session.updatedAt,
      identity: session.identity || 'history-teacher', messages: session.messages.map(validateMessage) };
  }
  function validateArchive(json) {
    if (!json || typeof json !== 'object' || Array.isArray(json)) fail('不是存档对象');
    for (const key of Object.keys(json)) if (!['version', 'sessions'].includes(key)) fail(`不接受字段 ${key}`);
    if (json.version !== 1) fail('版本不受支持');
    if (!Array.isArray(json.sessions) || json.sessions.length > MAX_SESSIONS) fail('会话数量超出上限');
    return { version: 1, sessions: json.sessions.map(validateSession) };
  }
  function createMemoryStore() {
    let sessions = [], messages = [];
    const list = () => sessions.slice().sort((a, b) => b.updatedAt - a.updatedAt)
      .map(session => ({ id: session.id, title: session.title, createdAt: session.createdAt, updatedAt: session.updatedAt, identity: session.identity }));
    const store = {
      persistent: false,
      async list() { return list(); },
      async load(sessionId) {
        const session = sessions.find(row => row.id === sessionId);
        return { session: session ? { ...session } : null, messages: messages.filter(row => row.sessionId === sessionId).map(row => ({ ...row })) };
      },
      async append(sessionId, message) {
        if (typeof sessionId !== 'string' || !ID_PATTERN.test(sessionId)) throw new Error('会话编号无效。');
        const now = Date.now();
        let session = sessions.find(row => row.id === sessionId);
        if (!session) { session = { id: sessionId, title: titleOf(message.content), createdAt: now, updatedAt: now, identity: message.identity || 'history-teacher' }; sessions.push(session); }
        const row = { id: message.id || `${sessionId}-${now.toString(36)}-${messages.length}`, sessionId, role: message.role === 'assistant' ? 'assistant' : 'user',
          content: String(message.content || '').slice(0, MAX_CONTENT), sources: (message.sources || []).slice(0, MAX_SOURCES), evidenceIds: (message.evidenceIds || []).slice(0, 10), createdAt: now };
        messages.push(row); session.updatedAt = now;
        if (session.title === '新对话' && row.role === 'user') session.title = titleOf(row.content);
        return { ...row };
      },
      async rename(sessionId, title) {
        const session = sessions.find(row => row.id === sessionId);
        if (!session) return null;
        session.title = String(title || '').trim().slice(0, MAX_TITLE) || session.title; session.updatedAt = Date.now();
        return { ...session };
      },
      async remove(sessionId) {
        sessions = sessions.filter(row => row.id !== sessionId); messages = messages.filter(row => row.sessionId !== sessionId);
      },
      async clear(sessionId) { messages = messages.filter(row => row.sessionId !== sessionId); },
      async exportAll() {
        return { version: 1, sessions: sessions.slice().sort((a, b) => a.createdAt - b.createdAt).map(session => ({
          id: session.id, title: session.title, createdAt: session.createdAt, updatedAt: session.updatedAt, identity: session.identity,
          messages: messages.filter(row => row.sessionId === session.id).sort((a, b) => a.createdAt - b.createdAt)
            .map(({ id, role, content, sources, evidenceIds, createdAt }) => ({ id, role, content, sources, evidenceIds, createdAt })) })) };
      },
      async importAll(json) {
        const archive = validateArchive(json);
        sessions = []; messages = [];
        for (const session of archive.sessions) {
          sessions.push({ id: session.id, title: session.title, createdAt: session.createdAt, updatedAt: session.updatedAt, identity: session.identity });
          for (const message of session.messages) messages.push({ ...message, sessionId: session.id });
        }
        return archive.sessions.length;
      }
    };
    return store;
  }
  function openDatabase(idb, timeoutMs) {
    return new Promise(resolve => {
      let request;
      try { request = idb.open(DB_NAME, VERSION); } catch (_) { resolve(null); return; }
      if (!request || typeof request !== 'object') { resolve(null); return; }
      const timer = setTimeout(() => resolve(null), timeoutMs);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(SESSIONS)) db.createObjectStore(SESSIONS, { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
        if (!db.objectStoreNames.contains(MESSAGES)) db.createObjectStore(MESSAGES, { keyPath: 'id' }).createIndex('sessionId', 'sessionId');
      };
      request.onsuccess = () => { clearTimeout(timer); resolve(request.result); };
      request.onerror = () => { clearTimeout(timer); resolve(null); };
      request.onblocked = () => { clearTimeout(timer); resolve(null); };
    });
  }
  function createIndexedStore(db) {
    const run = (stores, mode, work) => new Promise((resolve, reject) => {
      let transaction;
      try { transaction = db.transaction(stores, mode); } catch (error) { reject(error); return; }
      let result;
      try { result = work(transaction); } catch (error) { reject(error); return; }
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error || new Error('本地存储写入失败。'));
      transaction.onabort = () => reject(transaction.error || new Error('本地存储写入失败。'));
    });
    const readAll = (storeName, indexName, key) => new Promise((resolve, reject) => {
      const store = db.transaction(storeName, 'readonly').objectStore(storeName);
      const source = indexName ? store.index(indexName) : store;
      const request = key === undefined ? source.openCursor() : source.openCursor(key);
      const rows = [];
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) { resolve(rows); return; }
        rows.push(cursor.value); cursor.continue();
      };
    });
    return {
      persistent: true,
      async list() {
        const rows = await readAll(SESSIONS, 'updatedAt');
        return rows.sort((a, b) => b.updatedAt - a.updatedAt)
          .map(session => ({ id: session.id, title: session.title, createdAt: session.createdAt, updatedAt: session.updatedAt, identity: session.identity }));
      },
      async load(sessionId) {
        const session = await new Promise((resolve, reject) => {
          const request = db.transaction(SESSIONS, 'readonly').objectStore(SESSIONS).get(sessionId);
          request.onsuccess = () => resolve(request.result || null); request.onerror = () => reject(request.error);
        });
        const messages = (await readAll(MESSAGES, 'sessionId', sessionId)).sort((a, b) => a.createdAt - b.createdAt);
        return { session, messages };
      },
      async append(sessionId, message) {
        if (typeof sessionId !== 'string' || !ID_PATTERN.test(sessionId)) throw new Error('会话编号无效。');
        const now = Date.now();
        const row = { id: message.id || `${sessionId}-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, sessionId,
          role: message.role === 'assistant' ? 'assistant' : 'user', content: String(message.content || '').slice(0, MAX_CONTENT),
          sources: (message.sources || []).slice(0, MAX_SOURCES), evidenceIds: (message.evidenceIds || []).slice(0, 10), createdAt: now };
        await run([SESSIONS, MESSAGES], 'readwrite', transaction => {
          const sessions = transaction.objectStore(SESSIONS), messages = transaction.objectStore(MESSAGES);
          const get = sessions.get(sessionId);
          get.onsuccess = () => {
            const session = get.result || { id: sessionId, title: titleOf(message.content), createdAt: now, identity: message.identity || 'history-teacher' };
            session.updatedAt = now;
            if (session.title === '新对话' && row.role === 'user') session.title = titleOf(row.content);
            sessions.put(session); messages.put(row);
          };
        });
        return { ...row };
      },
      async rename(sessionId, title) {
        const { session } = await this.load(sessionId);
        if (!session) return null;
        session.title = String(title || '').trim().slice(0, MAX_TITLE) || session.title; session.updatedAt = Date.now();
        await run([SESSIONS], 'readwrite', transaction => transaction.objectStore(SESSIONS).put(session));
        return session;
      },
      async remove(sessionId) {
        await run([SESSIONS, MESSAGES], 'readwrite', transaction => {
          transaction.objectStore(SESSIONS).delete(sessionId);
          const index = transaction.objectStore(MESSAGES).index('sessionId');
          const request = index.openCursor(sessionId);
          request.onsuccess = () => { const cursor = request.result; if (cursor) { cursor.delete(); cursor.continue(); } };
        });
      },
      async clear(sessionId) {
        await run([MESSAGES], 'readwrite', transaction => {
          const index = transaction.objectStore(MESSAGES).index('sessionId');
          const request = index.openCursor(sessionId);
          request.onsuccess = () => { const cursor = request.result; if (cursor) { cursor.delete(); cursor.continue(); } };
        });
      },
      async exportAll() {
        const archive = { version: 1, sessions: [] };
        const rows = (await readAll(SESSIONS, 'updatedAt')).sort((a, b) => a.createdAt - b.createdAt);
        for (const session of rows) {
          const { messages } = await this.load(session.id);
          archive.sessions.push({ id: session.id, title: session.title, createdAt: session.createdAt, updatedAt: session.updatedAt,
            identity: session.identity || 'history-teacher',
            messages: messages.map(({ id, role, content, sources, evidenceIds, createdAt }) => ({ id, role, content, sources, evidenceIds, createdAt })) });
        }
        return archive;
      },
      async importAll(json) {
        const archive = validateArchive(json);
        await run([SESSIONS, MESSAGES], 'readwrite', transaction => {
          const sessions = transaction.objectStore(SESSIONS), messages = transaction.objectStore(MESSAGES);
          sessions.clear(); messages.clear();
          for (const session of archive.sessions) {
            const { messages: rows, ...meta } = session;
            sessions.put(meta);
            for (const row of rows) messages.put({ ...row, sessionId: session.id });
          }
        });
        return archive.sessions.length;
      }
    };
  }
  async function createStore({ indexedDB: idb, openTimeoutMs = 3000 } = {}) {
    if (!idb) return createMemoryStore();
    const db = await openDatabase(idb, openTimeoutMs);
    if (!db) return createMemoryStore();
    try { return createIndexedStore(db); }
    catch (_) { return createMemoryStore(); }
  }
  const exported = { createStore, createMemoryStore, validateArchive, newId, DB_NAME, MAX_SESSIONS, MAX_MESSAGES, MAX_CONTENT };
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  if (root) root.AtlasTutorChat = exported;
})(typeof window === 'undefined' ? null : window);
