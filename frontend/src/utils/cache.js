import { useState, useEffect } from 'react';

const globalCache = {};
const listeners = {}; // url -> Set of state setters

/**
 * Custom React hook for client-side caching and stale-while-revalidate fetching.
 * @param {string} url Endpoint URL to fetch
 * @param {string} token Authorization token
 * @param {object} options Configuration options
 */
export function useCachedData(url, token, options = {}) {
  const { staleTime = 60000, enabled = true } = options;
  const [data, setData] = useState(() => globalCache[url]?.data || null);
  const [loading, setLoading] = useState(() => !globalCache[url]);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!enabled || !token || !url) return;

    let isMounted = true;

    if (!listeners[url]) {
      listeners[url] = new Set();
    }
    listeners[url].add(setData);

    const fetchData = async (isBackground = false) => {
      if (!isBackground) setLoading(true);
      try {
        const headers = { 'Authorization': `Bearer ${token}` };
        const res = await fetch(url, { headers });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const result = await res.json();

        globalCache[url] = { data: result, timestamp: Date.now() };

        // Notify all listeners
        if (listeners[url]) {
          listeners[url].forEach(setter => setter(result));
        }
      } catch (err) {
        if (isMounted) setError(err.message);
      } finally {
        if (isMounted && !isBackground) setLoading(false);
      }
    };

    const cached = globalCache[url];
    const now = Date.now();

    if (cached) {
      setData(cached.data);
      if (now - cached.timestamp > staleTime) {
        // Stale: fetch in background
        fetchData(true);
      } else {
        setLoading(false);
      }
    } else {
      fetchData(false);
    }

    return () => {
      isMounted = false;
      if (listeners[url]) {
        listeners[url].delete(setData);
      }
    };
  }, [url, token, enabled, staleTime]);

  const refetch = async () => {
    if (!url || !token) return;
    setLoading(true);
    try {
      const headers = { 'Authorization': `Bearer ${token}` };
      const res = await fetch(url, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const result = await res.json();

      globalCache[url] = { data: result, timestamp: Date.now() };
      
      if (listeners[url]) {
        listeners[url].forEach(setter => setter(result));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return { data, loading, error, refetch };
}

/**
 * Perform a cached fetch with stale-while-revalidate and listener triggers.
 * @param {string} url Endpoint URL
 * @param {string} token Auth token
 * @param {number} staleTime stale window (defaults to 60s)
 * @param {function} onBackgroundUpdate callback triggered on background updates
 */
export async function cachedFetch(url, token, staleTime = 60000, onBackgroundUpdate = null) {
  const cached = globalCache[url];
  const now = Date.now();

  if (onBackgroundUpdate) {
    if (!listeners[url]) {
      listeners[url] = new Set();
    }
    listeners[url].add(onBackgroundUpdate);
  }

  if (cached) {
    console.log(`[Client Cache HIT]: ${url}`);
    if (now - cached.timestamp > staleTime) {
      // Trigger background update
      const headers = { 'Authorization': `Bearer ${token}` };
      fetch(url, { headers })
        .then(res => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then(result => {
          globalCache[url] = { data: result, timestamp: Date.now() };
          if (listeners[url]) {
            listeners[url].forEach(setter => setter(result));
          }
        })
        .catch(err => {
          if (!err.message.includes('403') && !err.message.includes('401')) {
            console.warn('[Background Revalidate Error]:', err.message);
          }
        });
    }
    return cached.data;
  }

  // Fresh load
  console.log(`[Client Cache MISS]: ${url}`);
  const headers = { 'Authorization': `Bearer ${token}` };
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const result = await res.json();
  globalCache[url] = { data: result, timestamp: now };
  
  if (listeners[url]) {
    listeners[url].forEach(setter => setter(result));
  }
  return result;
}

/**
 * Prefetch an endpoint in the background and cache its contents.
 * @param {string} url Endpoint URL to prefetch
 * @param {string} token Authorization token
 * @param {number} staleTime stale window (defaults to 60s)
 */
export function prefetchData(url, token, staleTime = 60000) {
  if (!url || !token) return;
  
  const cached = globalCache[url];
  const now = Date.now();
  
  if (cached && (now - cached.timestamp < staleTime)) {
    return;
  }

  const headers = { 'Authorization': `Bearer ${token}` };
  fetch(url, { headers })
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(result => {
      globalCache[url] = { data: result, timestamp: Date.now() };
      if (listeners[url]) {
        listeners[url].forEach(setter => setter(result));
      }
    })
    .catch(err => {
      if (!err.message.includes('403') && !err.message.includes('401')) {
        console.warn('[Cache Prefetch Warning]:', err.message);
      }
    });
}

/**
 * Retrieve cached data for a given URL without triggering any network requests.
 * @param {string} url Endpoint URL
 */
export function getCachedData(url) {
  return globalCache[url]?.data || null;
}

/**
 * Store data manually into the global client cache.
 * @param {string} url Endpoint URL
 * @param {any} data Response data
 */
export function setCachedData(url, data) {
  globalCache[url] = { data, timestamp: Date.now() };
  if (listeners[url]) {
    listeners[url].forEach(setter => setter(data));
  }
}

/**
 * Invalidate all or matching client-side cache entries.
 * @param {string} [pattern=null] Optional URL substring or prefix to target specific entries
 */
export function invalidateClientCache(pattern = null) {
  for (const key in globalCache) {
    if (!pattern || key.includes(pattern)) {
      delete globalCache[key];
    }
  }
}
