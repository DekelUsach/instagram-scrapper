// Configuración y variables de estado
let isRunning = false;
let isPaused = false;
let shouldStop = false;

let followersList = [];
let targetUserId = '';
let nextMaxId = '';
let rankToken = '';
let totalFollowersCount = 0;
let maxLimit = null;

let startTime = null;
let timerInterval = null;
let countdownInterval = null;
let scrapedUserIds = new Set();

// Instagram App ID común utilizado por el cliente web de Instagram
const IG_APP_ID = '936619743392459';

// Elementos del DOM
const elements = {
  authStatus: document.getElementById('auth-status'),
  authText: document.getElementById('auth-text'),
  targetUsername: document.getElementById('target-username'),
  batchSize: document.getElementById('batch-size'),
  batchDelay: document.getElementById('batch-delay'),
  maxLimit: document.getElementById('max-limit'),
  progressBar: document.getElementById('progress-bar'),
  progressPercent: document.getElementById('progress-percent'),
  statScraped: document.getElementById('stat-scraped'),
  statTarget: document.getElementById('stat-target'),
  statTime: document.getElementById('stat-time'),
  statEta: document.getElementById('stat-eta'),
  btnStart: document.getElementById('btn-start'),
  btnPause: document.getElementById('btn-pause'),
  btnStop: document.getElementById('btn-stop'),
  btnCsv: document.getElementById('btn-csv'),
  btnJson: document.getElementById('btn-json'),
  btnDedup: document.getElementById('btn-dedup'),
  tableBody: document.getElementById('table-body'),
  emptyState: document.getElementById('empty-state'),
  logConsole: document.getElementById('log-console'),
  tableSubtitle: document.getElementById('table-subtitle')
};

// Inicialización
document.addEventListener('DOMContentLoaded', () => {
  checkInstagramSession();
  setupEventListeners();
});

// Registrar eventos
function setupEventListeners() {
  elements.btnStart.addEventListener('click', handleStart);
  elements.btnPause.addEventListener('click', handlePause);
  elements.btnStop.addEventListener('click', handleStop);
  elements.btnCsv.addEventListener('click', exportToCSV);
  elements.btnJson.addEventListener('click', exportToJSON);
  elements.btnDedup.addEventListener('click', cleanDuplicates);
}

// Consola de registro en la interfaz
function log(message, type = 'system') {
  const time = new Date().toLocaleTimeString();
  const entry = document.createElement('div');
  entry.className = `log-entry`;
  
  let typeClass = '';
  if (type === 'warn') typeClass = 'log-warn';
  if (type === 'error') typeClass = 'log-error';
  
  entry.innerHTML = `<span class="log-time">[${time}]</span><span class="${typeClass}">${message}</span>`;
  elements.logConsole.appendChild(entry);
  elements.logConsole.scrollTop = elements.logConsole.scrollHeight;
}

// Helper para esperar
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Helper para realizar peticiones a través del Background Script (evita CORS)
function fetchFromBackground(url, headers = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({
      type: 'FETCH_DATA',
      url: url,
      headers: headers
    }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response) {
        reject(new Error('No response from background service worker'));
        return;
      }
      resolve(response);
    });
  });
}

// Helper para realizar peticiones a través de Background con reintentos para fallos de red o de servidor (5xx)
async function fetchWithRetry(url, headers = {}, retries = 3, delayMs = 3000) {
  for (let i = 1; i <= retries; i++) {
    try {
      const response = await fetchFromBackground(url, headers);
      
      // Si la respuesta es exitosa (200-299) o es un error del cliente (como 429, 401, 403, 404, 400),
      // retornamos la respuesta para que la lógica de la aplicación maneje la lógica de negocio.
      if (response && (response.ok || (response.status > 0 && response.status < 500))) {
        return response;
      }
      
      const statusText = response ? `Status ${response.status}` : 'Sin respuesta';
      throw new Error(`${statusText}: ${response?.errorText || 'Fallo de conexión o de servidor (5xx)'}`);
    } catch (error) {
      if (i === retries) {
        throw error;
      }
      log(`Fallo de conexión o servidor: ${error.message || error}. Reintentando en ${delayMs/1000}s... (Intento ${i} de ${retries})`, 'warn');
      await sleep(delayMs);
    }
  }
}

// Verificar la sesión de Instagram intentando obtener datos públicos básicos
async function checkInstagramSession() {
  log('Verificando sesión en Instagram...');
  try {
    const response = await fetchWithRetry('https://www.instagram.com/api/v1/users/web_profile_info/?username=instagram', {
      'x-ig-app-id': IG_APP_ID
    });

    if (response.ok) {
      elements.authStatus.className = 'auth-badge logged-in';
      elements.authText.innerText = 'Sesión de Instagram Activa';
      log('Sesión de Instagram confirmada con éxito.', 'system');
      return true;
    } else {
      throw new Error(response.errorText || 'No autenticado');
    }
  } catch (error) {
    elements.authStatus.className = 'auth-badge logged-out';
    elements.authText.innerText = 'No conectado a Instagram';
    log('Advertencia: No se detectó sesión activa de Instagram. Por favor, inicia sesión en instagram.com en otra pestaña antes de comenzar.', 'error');
    return false;
  }
}

// Iniciar proceso de extracción
async function handleStart() {
  if (isRunning) return;
  
  // Resetear estados y tablas
  followersList = [];
  scrapedUserIds.clear();
  nextMaxId = '';
  rankToken = generateUUID();
  shouldStop = false;
  isPaused = false;
  elements.tableBody.innerHTML = '';
  elements.emptyState.style.display = 'none';
  elements.btnCsv.disabled = true;
  elements.btnJson.disabled = true;
  elements.btnDedup.disabled = true;
  
  const username = elements.targetUsername.value.trim().replace('@', '');
  if (!username) {
    log('Por favor, introduce un nombre de usuario válido.', 'warn');
    return;
  }
  
  maxLimit = parseInt(elements.maxLimit.value) || null;
  const batchSizeVal = parseInt(elements.batchSize.value) || 50;
  const delaySec = parseInt(elements.batchDelay.value) || 8;
  
  log(`Iniciando extracción para @${username}...`);
  elements.btnStart.disabled = true;
  elements.targetUsername.disabled = true;
  elements.batchSize.disabled = true;
  elements.batchDelay.disabled = true;
  elements.maxLimit.disabled = true;
  
  elements.btnPause.disabled = false;
  elements.btnStop.disabled = false;
  isRunning = true;
  
  // Iniciar temporizador
  startTimer();

  try {
    // 1. Obtener ID de usuario e información del perfil con reintentos
    log(`Obteniendo ID del perfil para @${username}...`);
    const profileRes = await fetchWithRetry(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${username}`, {
      'x-ig-app-id': IG_APP_ID
    });
    
    if (profileRes.status === 401 || profileRes.status === 403) {
      elements.authStatus.className = 'auth-badge logged-out';
      elements.authText.innerText = 'Sesión Expirada';
      throw new Error(`Sesión expirada o inválida (Código ${profileRes.status}). Por favor, inicia sesión en instagram.com en otra pestaña.`);
    }
    
    if (!profileRes.ok) {
      throw new Error(`No se pudo obtener información del perfil. Código: ${profileRes.status}. ${profileRes.errorText || ''}`);
    }
    
    const profileData = profileRes.data;
    if (!profileData || !profileData.data || !profileData.data.user) {
      throw new Error('Usuario no encontrado o perfil privado sin acceso.');
    }
    
    const user = profileData.data.user;
    targetUserId = user.id;
    totalFollowersCount = user.edge_followed_by.count;
    
    elements.statTarget.innerText = totalFollowersCount.toLocaleString();
    log(`ID de Usuario: ${targetUserId}. Total Seguidores: ${totalFollowersCount}.`, 'system');
    
    // 2. Bucle de extracción por tandas
    let hasMore = true;
    let batchCount = 1;
    
    while (hasMore && isRunning && !shouldStop) {
      if (isPaused) {
        log('Extracción pausada. Esperando reanudación...', 'warn');
        while (isPaused && !shouldStop) {
          await sleep(500);
        }
        if (shouldStop) break;
        log('Extracción reanudada.', 'system');
      }
      
      const currentLimit = maxLimit ? Math.min(maxLimit, totalFollowersCount) : totalFollowersCount;
      if (maxLimit && followersList.length >= maxLimit) {
        log(`Se ha alcanzado el límite máximo configurado de ${maxLimit} seguidores.`, 'system');
        break;
      }
      
      log(`Iniciando Tanda #${batchCount} (objetivo: ${batchSizeVal} seguidores)...`);
      let accumulatedThisBatch = 0;
      
      // Bucle interno para acumular los seguidores requeridos en esta tanda por el usuario
      while (accumulatedThisBatch < batchSizeVal && hasMore && isRunning && !shouldStop) {
        if (isPaused) break; // Si se pausa en el camino, salimos para procesar la pausa
        
        const remainingForThisBatch = batchSizeVal - accumulatedThisBatch;
        const countToFetch = maxLimit 
          ? Math.min(remainingForThisBatch, maxLimit - followersList.length) 
          : remainingForThisBatch;
          
        if (countToFetch <= 0) break;
        
        log(`Consultando API de Instagram (Cursor: ${nextMaxId || 'inicio'})...`);
        const url = `https://www.instagram.com/api/v1/friendships/${targetUserId}/followers/?count=${countToFetch}${nextMaxId ? `&max_id=${nextMaxId}` : ''}&rank_token=${rankToken}`;
        
        const response = await fetchWithRetry(url, {
          'x-ig-app-id': IG_APP_ID
        });
        
        if (response.status === 429) {
          log('Instagram ha devuelto error 429 (Demasiadas peticiones). Iniciando cuenta regresiva de 120s antes de reintentar automáticamente...', 'error');
          playErrorAlertSound();
          
          isPaused = true;
          elements.btnPause.innerText = 'Reanudar (120s)';
          elements.btnPause.style.background = 'var(--grad-warning)';
          
          let secondsLeft = 120;
          if (countdownInterval) clearInterval(countdownInterval);
          countdownInterval = setInterval(() => {
            secondsLeft--;
            if (secondsLeft <= 0) {
              clearInterval(countdownInterval);
              countdownInterval = null;
              if (isPaused && isRunning && !shouldStop) {
                isPaused = false;
                elements.btnPause.innerText = 'Pausar';
                elements.btnPause.style.background = 'var(--bg-input)';
                log('El tiempo de espera de 429 ha finalizado. Reanudando extracción automáticamente...', 'system');
              }
            } else {
              if (isPaused && isRunning && !shouldStop) {
                elements.btnPause.innerText = `Reanudar (${secondsLeft}s)`;
                if (secondsLeft % 30 === 0) {
                  log(`Límite 429 activo. Faltan ${secondsLeft} segundos para el reintento automático...`, 'warn');
                }
              } else {
                clearInterval(countdownInterval);
                countdownInterval = null;
              }
            }
          }, 1000);
          
          break; // Salir del bucle interno
        }
        
        if (response.status === 401 || response.status === 403) {
          log('Error de sesión (401/403): Tu sesión de Instagram no es válida o ha expirado. Por favor, inicia sesión en instagram.com en otra pestaña antes de reanudar.', 'error');
          playErrorAlertSound();
          
          elements.authStatus.className = 'auth-badge logged-out';
          elements.authText.innerText = 'Sesión Expirada';
          
          elements.btnPause.innerText = 'Reanudar';
          elements.btnPause.style.background = 'var(--grad-success)';
          isPaused = true;
          break; // Salir del bucle interno
        }
        
        if (!response.ok) {
          throw new Error(`Instagram devolvió un error ${response.status} en la petición. ${response.errorText || ''}`);
        }
        
        const data = response.data;
        const newFollowers = data ? (data.users || []) : [];
        
        if (newFollowers.length === 0) {
          log('No se devolvieron nuevos seguidores en esta página. Fin de la lista.', 'warn');
          hasMore = false;
          break;
        }
        
        // Añadir y mostrar seguidores con prevención activa de duplicados
        newFollowers.forEach((f) => {
          if (maxLimit && followersList.length >= maxLimit) return;
          
          const userId = String(f.pk || f.id || '');
          if (scrapedUserIds.has(userId)) {
            log(`Seguidor duplicado @${f.username} omitido durante la extracción.`, 'warn');
            return;
          }
          
          scrapedUserIds.add(userId);
          const follower = {
            username: f.username,
            id: userId,
            is_private: f.is_private ? 'Sí' : 'No',
            is_verified: f.is_verified ? 'Sí' : 'No'
          };
          followersList.push(follower);
          appendFollowerToTable(follower, followersList.length);
        });
        
        accumulatedThisBatch += newFollowers.length;
        updateStats();
        
        nextMaxId = data ? data.next_max_id : '';
        hasMore = !!nextMaxId;
        
        // Si aún necesitamos más seguidores para completar esta tanda y hay más en IG
        if (accumulatedThisBatch < batchSizeVal && hasMore && !shouldStop && (maxLimit === null || followersList.length < maxLimit)) {
          log(`Pausa técnica de seguridad de 2 segundos antes de la siguiente página de la tanda...`);
          await sleep(2000);
        }
      }
      
      log(`Tanda #${batchCount} completada. Acumulados en esta tanda: ${accumulatedThisBatch} seguidores. Total extraídos: ${followersList.length}.`, 'system');
      
      if (hasMore && !shouldStop && !isPaused && (maxLimit === null || followersList.length < maxLimit)) {
        log(`Esperando el retraso configurado de ${delaySec} segundos antes de iniciar la tanda #${batchCount + 1}...`);
        updateETA(delaySec);
        await sleep(delaySec * 1000);
      }
      
      batchCount++;
    }
    
    log(`Proceso completado. Se extrajeron ${followersList.length} seguidores.`, 'system');
    
  } catch (error) {
    log(`Error durante la extracción: ${error.message}`, 'error');
    playErrorAlertSound();
    console.error(error);
  } finally {
    stopScraping();
  }
}

// Detener el scraper y limpiar controles
function stopScraping() {
  isRunning = false;
  isPaused = false;
  shouldStop = false;
  clearInterval(timerInterval);
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
  
  elements.btnStart.disabled = false;
  elements.targetUsername.disabled = false;
  elements.batchSize.disabled = false;
  elements.batchDelay.disabled = false;
  elements.maxLimit.disabled = false;
  
  elements.btnPause.disabled = true;
  elements.btnPause.innerText = 'Pausar';
  elements.btnPause.style.background = 'var(--bg-input)';
  elements.btnStop.disabled = true;
  
  if (followersList.length > 0) {
    elements.btnCsv.disabled = false;
    elements.btnJson.disabled = false;
    elements.btnDedup.disabled = false;
  } else {
    elements.emptyState.style.display = 'flex';
    elements.btnDedup.disabled = true;
  }
}

// Manejar Pausa / Reanudación
function handlePause() {
  if (!isRunning) return;
  
  if (isPaused) {
    isPaused = false;
    elements.btnPause.innerText = 'Pausar';
    elements.btnPause.style.background = 'var(--bg-input)';
    log('Reanudando proceso de extracción...');
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
  } else {
    isPaused = true;
    elements.btnPause.innerText = 'Reanudar';
    elements.btnPause.style.background = 'var(--grad-success)';
    log('Petición de pausa enviada. Esperando a terminar la tanda actual.');
  }
}

// Manejar Detención
function handleStop() {
  if (!isRunning) return;
  shouldStop = true;
  log('Deteniendo extracción. Guardando resultados actuales...', 'warn');
  if (isPaused) {
    isPaused = false; // Desbloquear bucle si estaba pausado
  }
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
}

// Temporizador
function startTimer() {
  startTime = Date.now();
  if (timerInterval) clearInterval(timerInterval);
  
  timerInterval = setInterval(() => {
    const elapsed = Date.now() - startTime;
    const minutes = Math.floor(elapsed / 60000);
    const seconds = Math.floor((elapsed % 60000) / 1000);
    elements.statTime.innerText = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }, 1000);
}

// Actualizar estadísticas de la interfaz
function updateStats() {
  const currentCount = followersList.length;
  elements.statScraped.innerText = currentCount.toLocaleString();
  
  // Calcular porcentaje
  const totalToConsider = maxLimit ? Math.min(maxLimit, totalFollowersCount) : totalFollowersCount;
  if (totalToConsider > 0) {
    const percent = Math.min(100, Math.round((currentCount / totalToConsider) * 100));
    elements.progressBar.style.width = `${percent}%`;
    elements.progressPercent.innerText = `${percent}%`;
  }
}

// Calcular y actualizar tiempo estimado restante (ETA)
function updateETA(delaySec) {
  const totalToConsider = maxLimit ? Math.min(maxLimit, totalFollowersCount) : totalFollowersCount;
  const remaining = totalToConsider - followersList.length;
  if (remaining <= 0) {
    elements.statEta.innerText = '00:00';
    return;
  }
  
  const batchSizeVal = parseInt(elements.batchSize.value) || 50;
  const remainingBatches = Math.ceil(remaining / batchSizeVal);
  
  // Como Instagram nos limita a ~25 seguidores por llamada, estimamos las subllamadas
  const callsPerBatch = Math.ceil(batchSizeVal / 25);
  const timePerBatch = (callsPerBatch * 3.5) + delaySec; // 2s de pausa técnica + 1.5s de respuesta promedio
  
  const totalSecondsLeft = remainingBatches * timePerBatch;
  
  const minLeft = Math.floor(totalSecondsLeft / 60);
  const secLeft = Math.floor(totalSecondsLeft % 60);
  
  elements.statEta.innerText = `${minLeft.toString().padStart(2, '0')}:${secLeft.toString().padStart(2, '0')}`;
}

// Añadir fila a la tabla
function appendFollowerToTable(follower, index) {
  const tr = document.createElement('tr');
  
  const isPrivateClass = follower.is_private === 'Sí' ? 'badge-yes' : 'badge-no';
  const isVerifiedClass = follower.is_verified === 'Sí' ? 'badge-verified' : 'badge-no';
  
  tr.innerHTML = `
    <td>${index}</td>
    <td>
      <div class="user-cell">
        <div class="user-name-wrapper">
          <span class="username">${follower.username}</span>
        </div>
      </div>
    </td>
    <td>${follower.id}</td>
    <td><span class="badge ${isPrivateClass}">${follower.is_private}</span></td>
    <td><span class="badge ${isVerifiedClass}">${follower.is_verified}</span></td>
  `;
  elements.tableBody.appendChild(tr);
}

// Exportar datos a CSV
function exportToCSV() {
  if (followersList.length === 0) return;
  
  const headers = ['Índice', 'Usuario', 'Instagram ID', 'Privado', 'Verificado'];
  const rows = followersList.map((f, i) => [
    i + 1,
    f.username,
    f.id,
    f.is_private,
    f.is_verified
  ]);
  
  let csvContent = '\uFEFF'; // BOM para soportar caracteres UTF-8 en Excel
  csvContent += headers.map(h => `"${h}"`).join(',') + '\n';
  
  rows.forEach(row => {
    csvContent += row.map(val => `"${val}"`).join(',') + '\n';
  });
  
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  
  const username = elements.targetUsername.value.trim().replace('@', '') || 'seguidores';
  a.download = `followers_${username}_${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  log('Archivo CSV descargado con éxito.');
}

// Exportar datos a JSON
function exportToJSON() {
  if (followersList.length === 0) return;
  
  const jsonContent = JSON.stringify(followersList, null, 2);
  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  
  const username = elements.targetUsername.value.trim().replace('@', '') || 'seguidores';
  a.download = `followers_${username}_${new Date().toISOString().slice(0,10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  log('Archivo JSON descargado con éxito.');
}

// Genera y reproduce un pitido de alerta sintetizado con Web Audio API en caso de error
function playErrorAlertSound() {
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    
    // Primer pitido corto y agudo
    let osc1 = audioCtx.createOscillator();
    let gain1 = audioCtx.createGain();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(450, audioCtx.currentTime);
    gain1.gain.setValueAtTime(0.2, audioCtx.currentTime);
    gain1.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.15);
    osc1.connect(gain1);
    gain1.connect(audioCtx.destination);
    osc1.start();
    osc1.stop(audioCtx.currentTime + 0.15);
    
    // Segundo pitido más grave e insistente (bocina)
    setTimeout(() => {
      let osc2 = audioCtx.createOscillator();
      let gain2 = audioCtx.createGain();
      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(150, audioCtx.currentTime);
      gain2.gain.setValueAtTime(0.25, audioCtx.currentTime);
      gain2.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.35);
      osc2.connect(gain2);
      gain2.connect(audioCtx.destination);
      osc2.start();
      osc2.stop(audioCtx.currentTime + 0.35);
    }, 180);
  } catch (e) {
    console.error('La API de AudioContext no está permitida o no es compatible:', e);
  }
}

// Eliminar duplicados manuales
function cleanDuplicates() {
  if (followersList.length === 0) return;
  
  const initialCount = followersList.length;
  const uniqueMap = new Map();
  followersList.forEach(follower => {
    if (!uniqueMap.has(follower.id)) {
      uniqueMap.set(follower.id, follower);
    }
  });
  
  followersList = Array.from(uniqueMap.values());
  const finalCount = followersList.length;
  const removedCount = initialCount - finalCount;
  
  // Sincronizar el conjunto de IDs
  scrapedUserIds = new Set(followersList.map(f => String(f.id)));
  
  // Limpiar y regenerar la tabla
  elements.tableBody.innerHTML = '';
  followersList.forEach((follower, index) => {
    appendFollowerToTable(follower, index + 1);
  });
  
  updateStats();
  
  if (removedCount > 0) {
    log(`Se eliminaron ${removedCount} seguidores duplicados. Lista de seguidores actualizada a ${finalCount} únicos.`, 'system');
  } else {
    log('No se encontraron seguidores duplicados en la lista actual.', 'system');
  }
  
  elements.btnDedup.disabled = followersList.length === 0;
}

// Advertencia antes de cerrar/recargar la pestaña si la extracción está activa
window.addEventListener('beforeunload', (event) => {
  if (isRunning) {
    event.preventDefault();
    event.returnValue = ''; // Muestra el diálogo estándar del navegador
  }
});

// Generar un UUID v4 para el rank_token de paginación
function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}
