/* Consulta estática del CSV. Adaptación del sondeo del panel anterior, sin DOM. */
(function (root) {
  'use strict';
  function create({ config, parse, onSnapshot = () => {}, onState = () => {} }) {
    const { CSV_URL, REFRESH_MS, TIMEOUT_MS, RETRY_DELAYS_MS } = config;
    const { DataError } = root.UNHData;
    let snapshot = null, lastSuccess = null, lastChange = null;
    let busy = false, needsRecovery = false, retryNotBefore = 0, timer = null;
    let started = false, disposed = false, requestNumber = 0;
    const state = () => ({ snapshot, lastSuccess, lastChange, busy, needsRecovery, retryNotBefore, requests: requestNumber });
    const emit = extra => onState({ ...state(), ...extra });
    const error = (message, retryable = true, retryAfterMs = 0) => Object.assign(new DataError('connection', message), { retryable, retryAfterMs });
    function retryAfter(value) {
      if (!value) return 0;
      const seconds = Number(value), delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
      return Number.isFinite(delay) ? Math.max(0, delay) : 0;
    }
    async function fetchSnapshot() {
      if (!CSV_URL) throw new DataError('config', 'No se configuró la URL pública del CSV.');
      if (navigator.onLine === false) throw error('Sin conexión a Internet.', false);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const url = new URL(CSV_URL);
        url.searchParams.set('_consulta', `${Date.now()}-${++requestNumber}`);
        const response = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: controller.signal });
        if (!response.ok) {
          const transient = [408, 429, 500, 502, 503, 504].includes(response.status);
          const delay = transient ? retryAfter(response.headers.get('Retry-After')) : 0;
          await response.body?.cancel();
          throw error(`El servidor del CSV publicado respondió con HTTP ${response.status}.`, transient, delay);
        }
        const bytes = await response.arrayBuffer();
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
        catch { throw new DataError('csv', 'CSV inválido: la respuesta no está codificada correctamente en UTF-8.'); }
        return parse(text);
      } catch (failure) {
        if (failure instanceof DataError) throw failure;
        throw error(controller.signal.aborted ? `Se agotó el tiempo de espera de ${TIMEOUT_MS / 1000} segundos.` : 'No se pudo descargar el CSV publicado.');
      } finally { clearTimeout(timeout); }
    }
    function schedule(delay = REFRESH_MS) {
      clearTimeout(timer);
      if (disposed) return;
      timer = setTimeout(() => {
        timer = null;
        if (document.visibilityState === 'hidden') schedule();
        else refresh('automatic');
      }, delay);
    }
    async function refresh(reason = 'manual') {
      if (disposed || busy) return;
      clearTimeout(timer); timer = null;
      if (Date.now() < retryNotBefore) {
        emit({ phase: 'error', reason, error: error('El servidor solicita una espera antes de otra consulta.', false) });
        schedule(retryNotBefore - Date.now());
        return;
      }
      busy = true;
      emit({ phase: 'loading', reason });
      try {
        for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
          if (disposed) break;
          if (attempt) emit({ phase: 'loading', reason, attempt });
          let next;
          try { next = await fetchSnapshot(); }
          catch (failure) {
            needsRecovery = true;
            retryNotBefore = Math.max(retryNotBefore, Date.now() + (failure.retryAfterMs || 0));
            const delay = Math.max(RETRY_DELAYS_MS[attempt] || 0, failure.retryAfterMs || 0);
            if (!failure.retryable || attempt === RETRY_DELAYS_MS.length || delay > REFRESH_MS) {
              emit({ phase: 'error', reason, error: failure });
              break;
            }
            emit({ phase: 'retrying', reason, error: failure, attempt: attempt + 1, delay });
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
          }
          if (disposed) break;
          const first = !snapshot, changed = !first && next.signature !== snapshot.signature;
          // No se reconstruye el dashboard si las seis columnas no cambiaron.
          if (first || changed) onSnapshot(next, { first, changed });
          snapshot = first || changed ? next : { ...snapshot, warnings: next.warnings };
          lastSuccess = new Date();
          if (changed) lastChange = lastSuccess;
          needsRecovery = false;
          emit({ phase: 'success', reason, result: first ? 'initial' : changed ? 'changed' : 'unchanged', changed });
          break;
        }
      } catch (failure) {
        needsRecovery = true;
        emit({ phase: 'error', reason, error: new DataError('processing', 'No se pudieron presentar los datos recibidos: ' + failure.message) });
      } finally {
        busy = false;
        emit({ phase: 'idle', reason });
        schedule(Math.max(REFRESH_MS, retryNotBefore - Date.now()));
      }
    }
    function resume() {
      if (disposed || busy || document.visibilityState === 'hidden' || navigator.onLine === false) return;
      if (needsRecovery || !lastSuccess || Date.now() - lastSuccess.getTime() >= REFRESH_MS) refresh('recovery');
    }
    function offline() {
      needsRecovery = true;
      if (!busy) emit({ phase: 'error', reason: 'offline', error: error('Sin conexión a Internet. Se consultará al recuperar la conexión.', false) });
    }
    return Object.freeze({
      refresh, getState: state,
      start() {
        if (started) return;
        started = true;
        document.addEventListener('visibilitychange', resume);
        addEventListener('pageshow', resume); addEventListener('online', resume); addEventListener('offline', offline);
        return refresh('initial');
      },
      dispose() {
        disposed = true; clearTimeout(timer);
        document.removeEventListener('visibilitychange', resume);
        removeEventListener('pageshow', resume); removeEventListener('online', resume); removeEventListener('offline', offline);
      }
    });
  }
  root.UNHSync = Object.freeze({ create });
})(globalThis);
