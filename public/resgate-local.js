(() => {
  const prefix = 'liare:liare_connected_v1:';
  const key = prefix + 'atelie_workspace_finance_v1';
  const out = document.getElementById('backup-status');
  const download = document.getElementById('backup-download');
  let backup;
  function readIndexedDB() {
    return new Promise(resolve => {
      if (!globalThis.indexedDB) return resolve(null);
      let req;
      try { req = indexedDB.open(prefix + 'cache'); }
      catch { resolve(null); return; }
      // Do not create storage on a clean browser or change the database version.
      req.onupgradeneeded = () => { req.transaction.abort(); };
      req.onerror = req.onblocked = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains('values')) { db.close(); resolve(null); return; }
          const tx = db.transaction('values', 'readonly');
          const read = tx.objectStore('values').get(key);
          tx.oncomplete = () => { db.close(); resolve(typeof read.result === 'string' ? read.result : null); };
          tx.onabort = tx.onerror = () => { db.close(); resolve(null); };
        } catch { db.close(); resolve(null); }
      };
    });
  }
  function valid(raw) {
    try {
      const d = JSON.parse(raw);
      return d && Array.isArray(d.materials) && Array.isArray(d.products) && Array.isArray(d.sales) &&
        d.settings && typeof d.settings === 'object' && !Array.isArray(d.settings) ? d : null;
    } catch { return null; }
  }
  function counts(d) {
    return {
      sales: d.sales.filter(s => s && !s.consignmentLocationId).length,
      materials: d.materials.length,
      products: d.products.length,
      purchases: Array.isArray(d.purchases) ? d.purchases.length : 0,
      other: ['sales', 'productions', 'projects', 'stockMovements', 'suppliers', 'customers'].reduce((n,k) => n + (Array.isArray(d[k]) ? d[k].length : 0), 0),
    };
  }
  download.onclick = () => {
    if (!backup) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'backup-liare-local-' + new Date().toISOString().slice(0,10) + '.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  (async () => {
    const durable = await readIndexedDB();
    let fallback = null;
    // The current app uses IndexedDB first; never substitute a potentially older copy
    // when a primary checkpoint exists but is invalid or empty.
    if (durable === null) try { fallback = localStorage.getItem(key); } catch {}
    const d = valid(durable ?? fallback);
    if (!d) {
      out.textContent = 'Não encontrei um backup local válido neste navegador. Isso não significa que o backup da nuvem tenha sido perdido.';
      return;
    }
    const c = counts(d);
    if (!(c.materials + c.products + c.purchases + c.other)) {
      out.textContent = 'A cópia local deste navegador está vazia. Tente o aparelho e o navegador que você usava no app antes do problema.';
      return;
    }
    backup = d;
    out.textContent = 'Cópia local encontrada: ' + c.sales + ' pedido(s), ' + c.materials + ' material(is), ' + c.products + ' produto(s) e ' + c.purchases + ' compra(s). Confira se os números fazem sentido antes de usar o arquivo.';
    document.getElementById('backup-note').hidden = false;
    download.disabled = false;
  })();
})();
