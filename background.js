// Background Service Worker para evadir restricciones de CORS en Manifest V3

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'FETCH_DATA') {
    const { url, headers } = message;

    fetch(url, {
      method: 'GET',
      headers: headers || {},
      credentials: 'include' // Obligatorio para enviar las cookies de sesión activa
    })
    .then(async (response) => {
      const status = response.status;
      const ok = response.ok;
      let data = null;
      let errorText = '';

      try {
        data = await response.json();
      } catch (e) {
        try {
          errorText = await response.text();
        } catch (textErr) {
          errorText = 'No se pudo leer el cuerpo de la respuesta';
        }
      }

      sendResponse({ ok, status, data, errorText });
    })
    .catch((error) => {
      sendResponse({ ok: false, status: 0, errorText: error.message });
    });

    return true; // Mantiene el canal abierto para la respuesta asíncrona
  }
});
