// Guarda o estado no IndexedDB do iPhone. Os dados nunca saem do aparelho, exceto pelo Exportar.
(function () {
  'use strict';
  const NOME = 'financas', LOJA = 'estado', CHAVE = 'principal';
  const abrir = () => new Promise((ok, erro) => {
    const r = indexedDB.open(NOME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(LOJA);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => erro(r.error);
  });
  async function ler() {
    const db = await abrir();
    return new Promise((ok, erro) => {
      const t = db.transaction(LOJA, 'readonly').objectStore(LOJA).get(CHAVE);
      t.onsuccess = () => ok(t.result || null);
      t.onerror = () => erro(t.error);
    });
  }
  async function gravar(estado) {
    const db = await abrir();
    return new Promise((ok, erro) => {
      const tx = db.transaction(LOJA, 'readwrite');
      tx.objectStore(LOJA).put(estado, CHAVE);
      tx.oncomplete = () => ok();
      tx.onerror = () => erro(tx.error);
    });
  }
  async function persistir() {
    try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) { /* sem suporte */ }
    return false;
  }
  window.DB = { ler, gravar, persistir };
})();
