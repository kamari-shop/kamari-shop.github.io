(() => {
  "use strict";

  function callbackName() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return "kamariJsonp_" + Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function jsonp(url, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const callback = callbackName();
      const script = document.createElement("script");
      const timeout = window.setTimeout(() => finish(new Error("Se agotó el tiempo de espera del servicio.")), timeoutMs);
      function finish(error, result) {
        window.clearTimeout(timeout);
        delete window[callback];
        script.remove();
        if (error) reject(error);
        else resolve(result);
      }
      window[callback] = result => finish(null, result);
      script.onerror = () => finish(new Error("No se pudo conectar con el servicio."));
      const separator = url.includes("?") ? "&" : "?";
      script.src = `${url}${separator}callback=${callback}&_=${Date.now()}`;
      document.head.appendChild(script);
    });
  }

  async function request(url, action, data = {}) {
    if (!url) throw new Error("El servicio no est? disponible en este momento.");
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    const requestId = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    const payload = JSON.stringify({ action, ...data, requestId });
    const responseUrl = `${url}${url.includes("?") ? "&" : "?"}action=result&requestId=${requestId}`;
    const responsePromise = (async () => {
      const started = Date.now();
      while (Date.now() - started < 25000) {
        await new Promise(resolve => window.setTimeout(resolve, 450));
        const result = await jsonp(responseUrl);
        if (!result.pending) return result;
      }
      throw new Error("el servicio no respondió a tiempo. Inténtalo nuevamente.");
    })();

    try {
      await fetch(url, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: payload
      });
    } catch (error) {
      throw new Error(`No se pudo enviar la solicitud: ${error.message}`);
    }

    const result = await responsePromise;
    if (!result || result.ok !== true) throw new Error(result && result.error ? result.error : "La operación no pudo completarse.");
    return result;
  }

  window.KAMARI_API = { jsonp, request };
})();
