/* ==========================================================================
   Elitex CMS — content store
   --------------------------------------------------------------------------
   • published : content.json as currently deployed
   • draft     : working copy (persisted to localStorage, drives live preview)
   • versions  : local snapshots for one-click restore
   • audit     : action log
   Emits 'cms:change' on every draft mutation so views & preview stay live.
   ========================================================================== */
(function (CMS) {
  'use strict';

  var DRAFT_KEY = 'elitexcms.draft.v1';
  var VERSIONS_KEY = 'elitexcms.versions.v1';
  var AUDIT_KEY = 'elitexcms.audit.v1';
  var SETTINGS_KEY = 'elitexcms.settings.v1';
  var SETTINGS_KEYS = ['repo', 'branch', 'githubTokenEnc', 'sessionTimeout', 'previewPage', 'cldCloudName', 'cldPreset', 'cldFolder'];

  var Store = {
    published: null,
    draft: null,
    _settingsCache: '',
    _savingSettings: false,
    settings: {
      repo: 'nuhudatti/Elitex-Interior',
      branch: 'main',
      githubTokenEnc: '',
      sessionTimeout: 30,
      previewPage: 'index.html',
      cldCloudName: 'dpdmb5t1l',
      cldPreset: '',
      cldFolder: 'elitex'
    },

    settingsPayload: function () {
      var out = {};
      SETTINGS_KEYS.forEach(function (k) { out[k] = Store.settings[k]; });
      return out;
    },

    /* ---------- boot ---------- */
    load: function () {
      try {
        var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
        if (s) Object.assign(Store.settings, s);
        Store._settingsCache = JSON.stringify(Store.settingsPayload());
      } catch (e) {}
      CMS.auth.timeoutMinutes = Store.settings.sessionTimeout || 30;

      return fetch('../content/content.json', { cache: 'no-cache' })
        .then(function (r) {
          if (!r.ok) throw new Error('content.json not found (' + r.status + ')');
          return r.json();
        })
        .then(function (json) {
          Store.published = json;
          var draft = null;
          try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) {}
          Store.draft = draft || CMS.clone(json);
          Store.syncCloudinary();
        });
    },

    /* Keep Cloudinary keys in browser settings so uploads still work if content.json has an empty preset. */
    syncCloudinary: function () {
      var integ = Store.draft.site.integrations || (Store.draft.site.integrations = {});
      var c = integ.cloudinary || (integ.cloudinary = {});
      if (!c.cloudName && Store.settings.cldCloudName) c.cloudName = Store.settings.cldCloudName;
      if (!c.uploadPreset && Store.settings.cldPreset) c.uploadPreset = Store.settings.cldPreset;
      if (!c.defaultFolder && Store.settings.cldFolder) c.defaultFolder = Store.settings.cldFolder;
      if (c.cloudName) Store.settings.cldCloudName = c.cloudName;
      if (c.uploadPreset) Store.settings.cldPreset = c.uploadPreset;
      if (c.defaultFolder) Store.settings.cldFolder = c.defaultFolder;
      Store.saveSettings();
    },

    saveSettings: function () {
      if (Store._savingSettings) return;
      Store._savingSettings = true;
      try {
        var json = JSON.stringify(Store.settingsPayload());
        if (json !== Store._settingsCache) {
          localStorage.setItem(SETTINGS_KEY, json);
          Store._settingsCache = json;
        }
        CMS.auth.timeoutMinutes = Store.settings.sessionTimeout || 30;
      } finally {
        Store._savingSettings = false;
      }
    },

    /* ---------- draft mutations ---------- */
    isDirty: function () {
      if (!Store.draft || !Store.published) return false;
      /* O(1) check — never JSON.stringify the full draft (causes stack overflow on publish). */
      return (Store.draft.updatedAt || '') !== (Store.published.updatedAt || '');
    },

    draftJson: function () {
      try { return JSON.stringify(Store.draft); }
      catch (e) { throw new Error('Draft is too large or invalid to publish.'); }
    },

    persistDraft: CMS.debounce(function () {
      Store.writeDraft();
    }, 300),

    writeDraft: function () {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(Store.draft));
      } catch (e) {
        CMS.toast('Draft too large for local storage', 'error');
      }
    },

    change: function (opts) {
      Store.draft.updatedAt = new Date().toISOString();
      Store.persistDraft();
      document.dispatchEvent(new CustomEvent('cms:change', { detail: opts || {} }));
    },

    set: function (path, value) {
      CMS.set(Store.draft, path, value);
      if (path === 'site.integrations.cloudinary.uploadPreset') Store.settings.cldPreset = String(value || '').trim();
      if (path === 'site.integrations.cloudinary.cloudName') Store.settings.cldCloudName = String(value || '').trim();
      if (path === 'site.integrations.cloudinary.defaultFolder') Store.settings.cldFolder = String(value || '').trim() || 'elitex';
      if (path.indexOf('site.integrations.cloudinary.') === 0) Store.saveSettings();
      Store.change({ path: path });
    },

    get: function (path) { return CMS.get(Store.draft, path); },

    discardDraft: function () {
      Store.draft = CMS.clone(Store.published);
      localStorage.setItem(DRAFT_KEY, JSON.stringify(Store.draft));
      document.dispatchEvent(new CustomEvent('cms:change', { detail: { reset: true } }));
    },

    markPublished: function () {
      /* Reuse draft reference fields — updatedAt match makes isDirty() false without re-stringifying. */
      Store.published = CMS.clone(Store.draft);
      document.dispatchEvent(new CustomEvent('cms:change', { detail: { published: true, skipPreview: true } }));
    },

    /* ---------- collections (lists with order/status) ---------- */
    list: function (path) {
      var arr = CMS.get(Store.draft, path);
      if (!Array.isArray(arr)) { arr = []; CMS.set(Store.draft, path, arr); }
      return arr;
    },

    addItem: function (path, item, prefix) {
      var arr = Store.list(path);
      item.id = item.id || CMS.uid(prefix || 'it');
      item.status = item.status || 'published';
      item.order = arr.length ? arr.reduce(function (m, i) { return Math.max(m, i.order || 0); }, 0) + 1 : 1;
      arr.push(item);
      Store.change({ path: path });
      Store.audit('create', path + ' → ' + (item.title || item.name || item.label || item.id));
      return item;
    },

    updateItem: function (path, id, patch) {
      var arr = Store.list(path);
      var it = arr.find(function (i) { return i.id === id; });
      if (it) {
        Object.assign(it, patch);
        Store.change({ path: path });
      }
      return it;
    },

    removeItem: function (path, id) {
      var arr = Store.list(path);
      var idx = arr.findIndex(function (i) { return i.id === id; });
      if (idx !== -1) {
        var removed = arr.splice(idx, 1)[0];
        Store.change({ path: path });
        Store.audit('delete', path + ' → ' + (removed.title || removed.name || removed.label || removed.id));
      }
    },

    duplicateItem: function (path, id, prefix) {
      var arr = Store.list(path);
      var it = arr.find(function (i) { return i.id === id; });
      if (!it) return null;
      var copy = CMS.clone(it);
      copy.id = CMS.uid(prefix || 'it');
      copy.status = 'draft';
      if (copy.title) copy.title += ' (copy)';
      else if (copy.name) copy.name += ' (copy)';
      copy.order = (it.order || 0) + 0.5;
      arr.push(copy);
      Store.normalizeOrder(path);
      Store.change({ path: path });
      Store.audit('duplicate', path + ' → ' + (it.title || it.name || it.id));
      return copy;
    },

    moveItem: function (path, id, beforeId) {
      var arr = Store.list(path);
      arr.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
      var from = arr.findIndex(function (i) { return i.id === id; });
      if (from === -1) return;
      var item = arr.splice(from, 1)[0];
      var to = beforeId ? arr.findIndex(function (i) { return i.id === beforeId; }) : arr.length;
      if (to === -1) to = arr.length;
      arr.splice(to, 0, item);
      arr.forEach(function (i, idx) { i.order = idx + 1; });
      Store.change({ path: path });
    },

    normalizeOrder: function (path) {
      var arr = Store.list(path);
      arr.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
      arr.forEach(function (i, idx) { i.order = idx + 1; });
    },

    /* ---------- versions ---------- */
    versions: function () {
      try {
        return JSON.parse(localStorage.getItem(VERSIONS_KEY) || '[]').map(function (v) {
          /* Corrupted snapshots (json stored as object) blow the stack when re-stringified. */
          if (v && v.json != null && typeof v.json !== 'string') {
            try { v.json = JSON.stringify(v.json); } catch (e) { v.json = '{}'; }
          }
          return v;
        });
      }
      catch (e) { return []; }
    },

    versionsPayload: function (list) {
      return list.map(function (v) {
        return {
          id: v.id,
          ts: v.ts,
          label: v.label,
          by: v.by,
          json: typeof v.json === 'string' ? v.json : '{}'
        };
      });
    },

    snapshot: function (label) {
      var draftJson;
      try { draftJson = Store.draftJson(); }
      catch (e) { CMS.toast(e.message || 'Could not snapshot draft', 'error'); return false; }
      var list = Store.versions();
      list.unshift({
        id: CMS.uid('ver'),
        ts: new Date().toISOString(),
        label: label || 'Manual snapshot',
        by: (CMS.auth.current || {}).name || 'unknown',
        json: draftJson
      });
      while (list.length > 8) list.pop();
      var payload = Store.versionsPayload(list);
      try { localStorage.setItem(VERSIONS_KEY, JSON.stringify(payload)); return true; }
      catch (e) {
        while (list.length > 1) {
          list.pop();
          payload = Store.versionsPayload(list);
          try { localStorage.setItem(VERSIONS_KEY, JSON.stringify(payload)); return true; } catch (e2) {}
        }
        CMS.toast('Snapshot storage full', 'error');
        return false;
      }
    },

    restoreVersion: function (id) {
      var v = Store.versions().find(function (x) { return x.id === id; });
      if (!v || v.json == null) return false;
      var raw = typeof v.json === 'string' ? v.json : JSON.stringify(v.json);
      Store.draft = JSON.parse(raw);
      localStorage.setItem(DRAFT_KEY, raw);
      document.dispatchEvent(new CustomEvent('cms:change', { detail: { reset: true } }));
      Store.audit('restore', 'Restored version from ' + CMS.fmtTime(v.ts));
      return true;
    },

    deleteVersion: function (id) {
      var list = Store.versions().filter(function (x) { return x.id !== id; });
      localStorage.setItem(VERSIONS_KEY, JSON.stringify(Store.versionsPayload(list)));
    },

    /* ---------- audit log ---------- */
    auditLog: function () {
      try { return JSON.parse(localStorage.getItem(AUDIT_KEY) || '[]'); }
      catch (e) { return []; }
    },

    audit: function (action, detail) {
      var list = Store.auditLog();
      list.unshift({
        ts: new Date().toISOString(),
        user: (CMS.auth.current || {}).name || 'system',
        action: action,
        detail: detail || ''
      });
      while (list.length > 300) list.pop();
      localStorage.setItem(AUDIT_KEY, JSON.stringify(list));
      document.dispatchEvent(new CustomEvent('cms:audit'));
    },

    /* ---------- media registry helpers ---------- */
    addMedia: function (entry) {
      entry.id = entry.id || CMS.uid('md');
      entry.addedAt = new Date().toISOString();
      Store.draft.media.unshift(entry);
      Store.change({ path: 'media' });
      return entry;
    },

    /* replace a media URL everywhere in the draft (deep) */
    replaceUrl: function (oldUrl, newUrl) {
      var count = 0;
      var walk = function (node) {
        if (Array.isArray(node)) { node.forEach(walk); return; }
        if (node && typeof node === 'object') {
          Object.keys(node).forEach(function (k) {
            if (typeof node[k] === 'string' && node[k].indexOf(oldUrl) !== -1) {
              node[k] = node[k].split(oldUrl).join(newUrl);
              count++;
            } else {
              walk(node[k]);
            }
          });
        }
      };
      walk(Store.draft);
      if (count) Store.change({ path: 'media' });
      return count;
    },

    usageCount: function (url) {
      var count = 0;
      var walk = function (node, inMedia) {
        if (Array.isArray(node)) { node.forEach(function (n) { walk(n, inMedia); }); return; }
        if (node && typeof node === 'object') {
          Object.keys(node).forEach(function (k) {
            if (typeof node[k] === 'string' && node[k] === url) count++;
            else walk(node[k], inMedia);
          });
        }
      };
      walk(Store.draft.pages, false);
      walk(Store.draft.site, false);
      return count;
    }
  };

  CMS.store = Store;
})(window.CMS);
