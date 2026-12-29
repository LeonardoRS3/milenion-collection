const API_BASE = "https://db.ygoprodeck.com/api/v7/cardinfo.php";
const DB_NAME = "milenion-card-catalog";
const DB_VERSION = 1;
const STORE_NAME = "catalog";
const CACHE_KEY = "ygoprodeck-v7-all-cards";
const CACHE_TTL = 48 * 60 * 60 * 1000;

let memoryCache = null;

function openCatalogDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB indisponível neste navegador."));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Não foi possível abrir o cache local."));
  });
}

async function readCatalogCache() {
  let database;

  try {
    database = await openCatalogDatabase();

    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get(CACHE_KEY);

      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("Não foi possível ler o cache local."));
      transaction.oncomplete = () => database.close();
      transaction.onerror = () => {
        database.close();
        reject(transaction.error || new Error("Falha ao ler o catálogo salvo."));
      };
    });
  } catch (error) {
    database?.close();
    console.warn("Cache local do catálogo indisponível:", error);
    return null;
  }
}

async function writeCatalogCache(cards) {
  let database;

  try {
    database = await openCatalogDatabase();

    await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(
        { savedAt: Date.now(), cards },
        CACHE_KEY
      );
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("Não foi possível salvar o catálogo localmente."));
      transaction.onabort = () => reject(transaction.error || new Error("O salvamento do catálogo foi cancelado."));
    });
  } catch (error) {
    console.warn("Não foi possível guardar o catálogo no cache local:", error);
  } finally {
    database?.close();
  }
}

async function requestAllCards(url) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("A API de cartas retornou uma resposta inválida.");
  }

  if (!response.ok || !Array.isArray(payload?.data)) {
    throw new Error(
      payload?.error ||
        `Não foi possível carregar o catálogo de cartas (HTTP ${response.status}).`
    );
  }

  return payload.data;
}

export async function fetchCardCatalog({ forceRefresh = false } = {}) {
  if (!forceRefresh && memoryCache?.cards?.length) {
    const isFresh = Date.now() - memoryCache.savedAt < CACHE_TTL;
    if (isFresh) return memoryCache.cards;
  }

  const stored = await readCatalogCache();
  const storedIsFresh =
    stored?.cards?.length > 0 && Date.now() - stored.savedAt < CACHE_TTL;

  if (!forceRefresh && storedIsFresh) {
    memoryCache = stored;
    return stored.cards;
  }

  try {
    // A API documenta sort=new e misc=yes. A ordem retornada por sort=new
    // também permite oferecer Mais recentes / Mais antigas sem inventar datas.
    let cards;
    let hasNewestOrder = false;
    try {
      cards = await requestAllCards(`${API_BASE}?sort=new&misc=yes`);
      hasNewestOrder = true;
    } catch (extendedError) {
      console.warn("Consulta completa com dados adicionais falhou; tentando sort=new:", extendedError);
      try {
        cards = await requestAllCards(`${API_BASE}?sort=new`);
        hasNewestOrder = true;
      } catch (sortedError) {
        console.warn("Consulta sort=new falhou; carregando catálogo básico:", sortedError);
        cards = await requestAllCards(API_BASE);
      }
    }

    // Só marca a ordem de recência quando a API confirmou sort=new.
    // No fallback básico, a interface não finge conhecer a data de lançamento.
    if (hasNewestOrder) {
      cards = cards.map((card, index) => ({
        ...card,
        __catalogNewestIndex: index,
      }));
    }

    const record = { savedAt: Date.now(), cards };
    memoryCache = record;
    await writeCatalogCache(cards);
    return cards;
  } catch (error) {
    // Se a API estiver temporariamente indisponível, ainda usamos a última cópia local.
    if (stored?.cards?.length) {
      console.warn("API indisponível; usando a última cópia local do catálogo.", error);
      memoryCache = stored;
      return stored.cards;
    }

    throw error;
  }
}

export const CARD_CATALOG_CACHE_TTL = CACHE_TTL;
