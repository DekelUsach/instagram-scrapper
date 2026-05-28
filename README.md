# 🌌 InExporter — Instagram Followers Extractor

[![Chrome Extension](https://img.shields.io/badge/Chrome_Extension-Manifest_V3-blueviolet?style=for-the-badge&logo=google-chrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![JavaScript](https://img.shields.io/badge/JavaScript-ES6+-yellow?style=for-the-badge&logo=javascript&logoColor=black)](https://developer.mozilla.org/es/docs/Web/JavaScript)
[![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)](https://opensource.org/licenses/MIT)

**InExporter** es una extensión de Chrome de alto rendimiento y diseño premium diseñada para extraer, filtrar y exportar de forma segura la lista de seguidores de cualquier cuenta de Instagram (pública, o privada bajo tu seguimiento) directamente a formatos **CSV** y **JSON**.

La aplicación opera bajo un enfoque de **cero servidores externos**, procesando todas las consultas localmente en tu propio navegador web para garantizar la absoluta privacidad de tus credenciales y datos.

---

## 🎨 Características Principales

*   **Diseño Premium Neon-Dark (Glassmorphism):** Interfaz gráfica inmersiva optimizada para una experiencia visual de alto nivel, con animaciones fluidas y gráficos de progreso dinámicos.
*   **Paginación Inteligente por Tandas:** Permite configurar tamaños de tanda personalizados y retrasos en segundos entre consultas para imitar la navegación humana.
*   **Resiliencia a Errores de Red y API:**
    *   **Auto-reintentos:** Reintenta automáticamente hasta 3 veces peticiones que fallen temporalmente a nivel de red o servidor.
    *   **Enfriamiento 429 Automático:** Detección de límite de peticiones de Instagram (HTTP 429) con cuenta regresiva de **120 segundos** para detener temporalmente el scraper antes de reanudar automáticamente.
    *   **Alerta Acústica:** Sintetiza un sonido de alarma personalizado utilizando **Web Audio API** ante errores críticos o bloqueos temporales.
    *   **Detección de Sesión Expirada:** Identificación inmediata (HTTP 401/403) para solicitar al usuario reactivar su sesión en la pestaña principal de Instagram sin perder el progreso acumulado.
*   **Depuración de Duplicados de Alta Eficiencia:**
    *   Filtro en tiempo real con complejidad temporal $O(1)$ usando `Set` de JavaScript.
    *   Botón manual para limpieza y reordenamiento de duplicados ("Limpiar Duplicados").
*   **Exportación Versátil:** Descarga local inmediata en formato **CSV** (con UTF-8 BOM compatible con Microsoft Excel) y **JSON**.

---

## ⚙️ Arquitectura y Flujo de Datos

La extensión aprovecha el modelo de **Manifest V3** de Chrome para canalizar las solicitudes de API mediante un canal de mensajería asíncrona hacia el *Background Service Worker*, superando las restricciones tradicionales de CORS (Cross-Origin Resource Sharing) en navegadores:

```mermaid
graph TD
    A["Usuario (Browser)"] -->|Clic en Extensión| B["Popup (popup.html)"]
    B -->|Abrir Panel| C["Dashboard (dashboard.html / dashboard.js)"]
    C -->|Petición de Extracción (Fetch)| D["Background Worker (background.js)"]
    D -->|Inyecta Cookies de Sesión Activa| E["Instagram API (i.instagram.com)"]
    E -->|Devuelve Datos JSON (Tandas ~25)| D
    D -->|Retorna Datos a| C
    C -->|Filtro Duplicados O1| F["Limpieza y Almacenamiento en Memoria"]
    F -->|Exportar| G["Archivo CSV / JSON"]
    C -->|Manejo 429 / Error| H["Alarma Acústica (Web Audio API) y Pausa 120s"]
```

---

## 🛠️ Instalación en Modo Desarrollador

Para ejecutar esta extensión localmente en Google Chrome, sigue estos pasos:

1.  **Descarga o clona** este repositorio en tu computadora.
2.  Abre Google Chrome y dirígete a `chrome://extensions/` (o selecciona *Extensiones* > *Gestionar extensiones* desde el menú del navegador).
3.  Activa el **Modo de desarrollador** ubicado en la esquina superior derecha.
4.  Haz clic en el botón **Cargar descomprimida** (Load unpacked) en la esquina superior izquierda.
5.  Selecciona la carpeta raíz del proyecto (la carpeta que contiene el archivo `manifest.json`).
6.  ¡Listo! Fija la extensión en tu barra de herramientas para acceder fácilmente.

---

## 🚀 Guía de Uso

1.  Abre una pestaña en Chrome, ve a [instagram.com](https://www.instagram.com) e inicia sesión con tu cuenta.
2.  Haz clic en el icono de **InExporter** en la esquina de extensiones y pulsa el botón **"Abrir Dashboard"**.
3.  En el panel de configuración:
    *   **Usuario Objetivo:** Introduce el nombre de usuario de Instagram de la cuenta a extraer (por ejemplo: `@dekel_usach` o `dekel_usach`).
    *   **Tamaño de Tanda:** Cantidad de seguidores que se solicitarán antes de realizar la pausa de seguridad (Recomendado: `50` a `100`).
    *   **Retraso de Tanda (segundos):** Pausa técnica para evitar la detección de spam (Recomendado: `8` a `15` segundos).
    *   **Límite Máximo:** Si deseas detener la extracción en un número específico de seguidores, ingrésalo aquí (déjalo vacío para extraer todos).
4.  Haz clic en **Comenzar Extracción**.
5.  Puedes pausar o detener el proceso en cualquier momento. Una vez finalizado, presiona **Exportar CSV** o **Exportar JSON** para descargar tu base de datos local.

---

## 📌 Limitaciones Técnicas e Integridad de Datos

> [!IMPORTANT]
> **¿Por qué la extracción puede traer menos seguidores de los que indica el perfil en Instagram?**
>
> 1. **Contador en Caché e Inactivos:** El número oficial de seguidores que muestra Instagram en un perfil es un contador acumulado y guardado en caché. Este contador contempla bots detectados, cuentas bloqueadas, cuentas suspendidas temporalmente o perfiles desactivados de forma voluntaria. Sin embargo, al consultar a la API de relaciones en tiempo real, Instagram **excluye estas cuentas inactivas**, entregando únicamente los usuarios activos. Esto genera típicamente una brecha del 10% al 20% en cuentas de tamaño medio/alto.
> 2. **Límite del Cliente Web:** Al simular el entorno web de escritorio para máxima seguridad y evitar bloqueos, Instagram puede imponer límites estrictos de paginación una vez superados los 4000-5000 registros, deteniendo la entrega del cursor. Intentar evadir esto emulando firmas de aplicación móvil eleva de manera crítica el riesgo de baneo de la cuenta emisora.

---

## 🔒 Privacidad y Seguridad

*   **Sin Servidor:** Esta extensión no interactúa con servidores de terceros. Todas tus cookies de sesión permanecen en tu computadora y se transmiten directamente y de forma segura hacia los servidores oficiales de Instagram.
*   **Anti-Baneo Integrado:** El uso de UUIDs únicos para el parámetro `rank_token` e intervalos de espera humana mitigará las sospechas del algoritmo de detección de bots de la plataforma. Sin embargo, se aconseja no abusar del límite de peticiones diario.

---

## 📝 Licencia

Este proyecto se encuentra bajo la Licencia **MIT**. Consulta el archivo de licencia para obtener más información.
